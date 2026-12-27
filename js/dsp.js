// Análise de áudio: acordes, tom e afinador. Tudo roda no próprio aparelho.
(function (root) {
  const mod = n => ((n % 12) + 12) % 12;

  function fftMag(x) {
    const n = x.length, re = Float64Array.from(x), im = new Float64Array(n);
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j |= bit;
      if (i < j) { const t = re[i]; re[i] = re[j]; re[j] = t; }
    }
    for (let len = 2; len <= n; len <<= 1) {
      const a = -2 * Math.PI / len, wr = Math.cos(a), wi = Math.sin(a);
      for (let i = 0; i < n; i += len) {
        let cr = 1, ci = 0;
        for (let k = 0; k < len / 2; k++) {
          const p = i + k, q = p + len / 2;
          const vr = re[q] * cr - im[q] * ci, vi = re[q] * ci + im[q] * cr;
          re[q] = re[p] - vr; im[q] = im[p] - vi; re[p] += vr; im[p] += vi;
          const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
        }
      }
    }
    const mag = new Float64Array(n / 2);
    for (let i = 0; i < n / 2; i++) mag[i] = Math.hypot(re[i], im[i]);
    return mag;
  }

  // Energia por nota (chroma) e por nota grave (bass), a partir dos picos do espectro.
  function chroma(frame, sr) {
    const n = frame.length, win = new Float64Array(n);
    let rms = 0;
    for (let i = 0; i < n; i++) {
      rms += frame[i] * frame[i];
      win[i] = frame[i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / (n - 1)));
    }
    rms = Math.sqrt(rms / n);
    const mag = fftMag(win), all = new Array(12).fill(0), bass = new Array(12).fill(0);
    const lo = Math.ceil(70 * n / sr), hi = Math.min(n / 2 - 2, Math.floor(2000 * n / sr));
    let top = 0;
    for (let i = lo; i <= hi; i++) top = Math.max(top, mag[i]);
    for (let i = lo; i <= hi; i++) {
      const m = mag[i];
      if (m < top * 0.04 || m < mag[i - 1] || m < mag[i + 1]) continue;
      const a = Math.log(mag[i - 1] + 1e-9), b = Math.log(m + 1e-9), c = Math.log(mag[i + 1] + 1e-9);
      const f = (i + 0.5 * (a - c) / (a - 2 * b + c || 1)) * sr / n;
      const midi = 69 + 12 * Math.log2(f / 440);
      const near = Math.round(midi), w = Math.sqrt(m) * Math.max(0, 1 - 2 * Math.abs(midi - near));
      all[mod(near)] += w * (f < 1000 ? 1 : 0.5);
      if (f < 200) bass[mod(near)] += w;
    }
    const norm = v => { const s = Math.hypot(...v); return s ? v.map(x => x / s) : v; };
    return { chroma: norm(all), bass: norm(bass), rms };
  }

  const TYPES = [['', [0, 4, 7], 0], ['m', [0, 3, 7], 0], ['7', [0, 4, 7, 10], 0.035], ['m7', [0, 3, 7, 10], 0.035], ['7M', [0, 4, 7, 11], 0.035]];

  function matchChord(ch, bass) {
    let best = null;
    for (let root = 0; root < 12; root++) {
      for (const [suf, ivs, cost] of TYPES) {
        let dot = 0;
        for (const i of ivs) dot += ch[mod(root + i)];
        const score = dot / Math.sqrt(ivs.length) + 0.12 * bass[root] - cost;
        if (!best || score > best.score) best = { root, suf, score };
      }
    }
    return best;
  }

  const MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
  const MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
  function corr(a, b) {
    const ma = a.reduce((x, y) => x + y) / 12, mb = b.reduce((x, y) => x + y) / 12;
    let n = 0, da = 0, db = 0;
    for (let i = 0; i < 12; i++) { n += (a[i] - ma) * (b[i] - mb); da += (a[i] - ma) ** 2; db += (b[i] - mb) ** 2; }
    return n / Math.sqrt(da * db || 1);
  }

  // Tom: perfil das notas + quanto os acordes encontrados cabem no campo harmônico.
  function findKey(profile, chords) {
    let best = null;
    for (let k = 0; k < 12; k++) {
      for (const minor of [false, true]) {
        let score = corr(profile, (minor ? MINOR : MAJOR).map((_, i) => (minor ? MINOR : MAJOR)[mod(i - k)]));
        const field = minor ? { 0: 'm', 3: '', 5: 'm', 7: '*', 8: '', 10: '' } : { 0: '', 2: 'm', 4: 'm', 5: '', 7: '', 9: 'm' };
        let total = 0, fit = 0;
        chords.forEach((c, i) => {
          const d = c.dur || 1, deg = mod(c.root - k), q = /^m(?!aj)/.test(c.suf) ? 'm' : '';
          total += d;
          if (field[deg] === '*' || field[deg] === q) fit += d * (deg === 0 ? 1.5 : 1);
          if (deg === 0 && field[0] === q && (i === 0 || i === chords.length - 1)) score += 0.08;
        });
        if (total) score += 0.6 * fit / total;
        if (!best || score > best.score) best = { k, minor, score };
      }
    }
    return best;
  }

  const SIZE = 8192, HOP = 2048;
  async function analyze(x, sr, onProgress) {
    const frames = [], profile = new Array(12).fill(0);
    for (let at = 0, i = 0; at + SIZE <= x.length; at += HOP, i++) {
      const f = chroma(x.subarray(at, at + SIZE), sr);
      frames.push(f);
      if (f.rms > 0.008) f.chroma.forEach((v, p) => (profile[p] += v));
      if (i % 40 === 39) { if (onProgress) onProgress(at / x.length); await new Promise(r => setTimeout(r)); }
    }
    // suaviza entre janelas vizinhas antes de decidir o acorde
    const labels = frames.map((f, i) => {
      if (f.rms <= 0.008) return null;
      const ch = new Array(12).fill(0), ba = new Array(12).fill(0);
      for (let j = Math.max(0, i - 3); j <= Math.min(frames.length - 1, i + 3); j++) {
        for (let p = 0; p < 12; p++) { ch[p] += frames[j].chroma[p]; ba[p] += frames[j].bass[p]; }
      }
      const s = Math.hypot(...ch) || 1, sb = Math.hypot(...ba) || 1;
      const m = matchChord(ch.map(v => v / s), ba.map(v => v / sb));
      return m.root + ':' + m.suf;
    });
    const hop = HOP / sr, segs = [];
    labels.forEach((l, i) => {
      const last = segs[segs.length - 1];
      if (last && last.label === l) last.end = (i + 1) * hop;
      else segs.push({ label: l, start: i * hop, end: (i + 1) * hop });
    });
    const out = [];
    for (const s of segs) {
      if (!s.label || s.end - s.start < 0.45) continue;
      const last = out[out.length - 1];
      if (last && last.label === s.label) { last.end = s.end; continue; }
      const [r, suf] = s.label.split(':');
      out.push({ label: s.label, root: +r, suf, start: s.start, end: s.end });
    }
    out.forEach(s => (s.dur = s.end - s.start));
    return { segs: out, key: findKey(profile, out) };
  }

  // Frequência fundamental (método YIN) para o afinador.
  function pitch(buf, sr) {
    const half = buf.length >> 1;
    let rms = 0;
    for (let i = 0; i < buf.length; i++) rms += buf[i] * buf[i];
    if (Math.sqrt(rms / buf.length) < 0.008) return null;
    const max = Math.min(half, Math.ceil(sr / 60)), d = new Float64Array(max);
    for (let tau = 1; tau < max; tau++) {
      let s = 0;
      for (let i = 0; i < half; i++) { const v = buf[i] - buf[i + tau]; s += v * v; }
      d[tau] = s;
    }
    let sum = 0;
    d[0] = 1;
    for (let tau = 1; tau < max; tau++) { sum += d[tau]; d[tau] = d[tau] * tau / (sum || 1); }
    for (let tau = Math.floor(sr / 1000); tau < max - 1; tau++) {
      if (d[tau] < 0.15) {
        while (tau + 1 < max - 1 && d[tau + 1] < d[tau]) tau++;
        const a = d[tau - 1], b = d[tau], c = d[tau + 1];
        return sr / (tau + 0.5 * (a - c) / (a - 2 * b + c || 1));
      }
    }
    return null;
  }

  const api = { chroma, matchChord, findKey, analyze, pitch, SIZE };
  if (typeof module !== 'undefined') module.exports = api; else root.DSP = api;
})(this);
