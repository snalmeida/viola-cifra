package app.violacifra;

import android.view.Window;
import android.view.View;
import android.graphics.Color;
import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import androidx.webkit.WebViewAssetLoader;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Iterator;

public class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private WebView web;
    private PermissionRequest pendingMic;
    private ValueCallback<Uri[]> pendingFile;
    private String pendingBackup;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        setContentView(web);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);

        final WebViewAssetLoader assets = new WebViewAssetLoader.Builder()
                .addPathHandler("/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                return assets.shouldInterceptRequest(r.getUrl());
            }

            // links de fora abrem no navegador; a ponte nativa só atende o próprio app
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                if (HOST.equals(r.getUrl().getHost())) return false;
                startActivity(new Intent(Intent.ACTION_VIEW, r.getUrl()));
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(PermissionRequest request) {
                if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                    request.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
                } else {
                    pendingMic = request;
                    requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, 1);
                }
            }

            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (pendingFile != null) pendingFile.onReceiveValue(null);
                pendingFile = callback;
                Intent i = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
                i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
                startActivityForResult(i, 2);
                return true;
            }
        });
        web.addJavascriptInterface(new Bridge(), "Android");
        web.loadUrl("https://" + HOST + "/index.html");
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        if (pendingMic == null) return;
        if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) {
            pendingMic.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
        } else {
            pendingMic.deny();
        }
        pendingMic = null;
    }

    @Override
    protected void onActivityResult(int code, int result, Intent data) {
        if (code == 3) {
            writeBackup(result == RESULT_OK && data != null ? data.getData() : null);
            return;
        }
        if (code != 2 || pendingFile == null) return;
        Uri[] uris = null;
        if (result == RESULT_OK && data != null) {
            if (data.getClipData() != null) {
                uris = new Uri[data.getClipData().getItemCount()];
                for (int i = 0; i < uris.length; i++) uris[i] = data.getClipData().getItemAt(i).getUri();
            } else if (data.getData() != null) {
                uris = new Uri[]{data.getData()};
            }
        }
        pendingFile.onReceiveValue(uris);
        pendingFile = null;
    }

    private void writeBackup(Uri uri) {
        boolean ok = false;
        if (uri != null && pendingBackup != null) {
            try (OutputStream out = getContentResolver().openOutputStream(uri, "wt")) {
                out.write(pendingBackup.getBytes("UTF-8"));
                ok = true;
            } catch (Exception e) {
                ok = false;
            }
        }
        pendingBackup = null;
        web.evaluateJavascript("window.onSaved(" + ok + ")", null);
    }

    private static boolean allowed(URL url) {
        return "https".equals(url.getProtocol()) && "www.cifraclub.com.br".equals(url.getHost());
    }

    private static String fetch(String address) throws Exception {
        URL url = new URL(address);
        for (int hop = 0; hop < 4; hop++) {
            if (!allowed(url)) throw new Exception("endereço não permitido");
            HttpURLConnection c = (HttpURLConnection) url.openConnection();
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(15000);
            c.setReadTimeout(15000);
            try {
                int status = c.getResponseCode();
                if (status >= 300 && status < 400 && c.getHeaderField("Location") != null) {
                    url = new URL(url, c.getHeaderField("Location"));
                    continue;
                }
                if (status != 200) throw new Exception("o site respondeu " + status);
                try (InputStream in = c.getInputStream()) {
                    ByteArrayOutputStream out = new ByteArrayOutputStream();
                    byte[] buf = new byte[16384];
                    int n;
                    while ((n = in.read(buf)) > 0) {
                        out.write(buf, 0, n);
                        if (out.size() > 4_000_000) throw new Exception("página grande demais");
                    }
                    return out.toString("UTF-8");
                }
            } finally {
                c.disconnect();
            }
        }
        throw new Exception("redirecionamentos demais");
    }

    // Pedido à IA feito pelo Android: sem as travas do navegador e com o motivo real quando falha.
    private static String[] post(String address, String headers, String body) throws Exception {
        URL url = new URL(address);
        String host = url.getHost();
        if (!"https".equals(url.getProtocol())
                || !("generativelanguage.googleapis.com".equals(host) || "api.anthropic.com".equals(host))) {
            throw new Exception("endereço não permitido");
        }
        HttpURLConnection c = (HttpURLConnection) url.openConnection();
        c.setInstanceFollowRedirects(false);
        c.setConnectTimeout(20000);
        c.setReadTimeout(120000);
        c.setRequestMethod("POST");
        c.setDoOutput(true);
        JSONObject h = new JSONObject(headers);
        for (Iterator<String> names = h.keys(); names.hasNext(); ) {
            String name = names.next();
            c.setRequestProperty(name, h.getString(name));
        }
        try {
            try (OutputStream out = c.getOutputStream()) {
                out.write(body.getBytes("UTF-8"));
            }
            int status = c.getResponseCode();
            InputStream in = status >= 400 ? c.getErrorStream() : c.getInputStream();
            return new String[]{String.valueOf(status), in == null ? "" : read(in)};
        } finally {
            c.disconnect();
        }
    }

    private static String read(InputStream in) throws Exception {
        try (InputStream input = in) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            int n;
            while ((n = input.read(buf)) > 0) {
                out.write(buf, 0, n);
                if (out.size() > 4_000_000) throw new Exception("resposta grande demais");
            }
            return out.toString("UTF-8");
        }
    }

    private class Bridge {
        @JavascriptInterface
        public void post(String id, String address, String headers, String body) {
            new Thread(() -> {
                String status = "0";
                String text;
                try {
                    String[] r = MainActivity.post(address, headers, body);
                    status = r[0];
                    text = r[1];
                } catch (Exception e) {
                    text = e.getClass().getSimpleName() + ": " + e.getMessage();
                }
                String js = "window.onPost(" + JSONObject.quote(id) + "," + status + "," + JSONObject.quote(text) + ")";
                runOnUiThread(() -> web.evaluateJavascript(js, null));
            }).start();
        }

        @JavascriptInterface
        public void download(String address) {
            new Thread(() -> {
                boolean ok = true;
                String data;
                try {
                    data = fetch(address);
                } catch (Exception e) {
                    ok = false;
                    data = String.valueOf(e.getMessage());
                }
                String js = "window.onCifra(" + ok + "," + JSONObject.quote(data) + ")";
                runOnUiThread(() -> web.evaluateJavascript(js, null));
            }).start();
        }

        // abre a tela do Android para escolher onde guardar o arquivo (Downloads, Drive...)
        @JavascriptInterface
        public void saveFile(String name, String text) {
            runOnUiThread(() -> {
                pendingBackup = text;
                Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                        .setType("application/json").putExtra(Intent.EXTRA_TITLE, name);
                startActivityForResult(i, 3);
            });
        }

        // barras do sistema na mesma cor do tema escolhido
        @JavascriptInterface
        public void setTheme(boolean light) {
            runOnUiThread(() -> {
                int color = Color.parseColor(light ? "#F6F4F0" : "#17181B");
                Window w = getWindow();
                w.setStatusBarColor(color);
                w.setNavigationBarColor(color);
                w.getDecorView().setBackgroundColor(color);
                w.getDecorView().setSystemUiVisibility(light
                        ? View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR : 0);
            });
        }

        @JavascriptInterface
        public void share(String text) {
            Intent i = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text);
            runOnUiThread(() -> startActivity(Intent.createChooser(i, "Salvar backup")));
        }
    }
}
