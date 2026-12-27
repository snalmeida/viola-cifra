# Viola Cifra

App para violonistas, em português. Funciona no navegador do celular e sem internet depois do primeiro acesso.

- **Tom:** reconhece o acorde ao vivo, ou analisa uma gravação e mostra o tom, a sequência, os desenhos no braço e a casa do capotraste.
- **Cifras:** suas músicas (digitadas, coladas ou importadas de .txt), com transposição, capotraste, rolagem automática e backup.
- **Na cifra:** repertórios, modo palco, simplificar acordes, metrônomo, link do YouTube e acompanhamento pelo microfone.
- **Busca:** procura músicas no Cifra Club pelo nome.
- **Treino:** troca de acordes com batida e andamento.
- **Afinador:** pelo microfone, com som de referência para cada corda.

## Cifra Club

Cole o link de uma música para guardá-la no aparelho (só no APK; na web, importe a página salva em .html).
As cifras e letras pertencem aos seus autores e ao Cifra Club: use para estudo pessoal, não republique, e confira os termos do site.

## APK

O GitHub Actions gera o `viola-cifra.apk` e publica na aba Releases. O app Android está em `android/`.

## Créditos

Busca, repertórios, modo palco, simplificação e acompanhamento foram inspirados no [CifrasHub](https://github.com/actus7/cifrashub) (MIT). A importação segue a ideia do [cifraclub-api](https://github.com/code4music/cifraclub-api).

## Rodar

    python3 -m http.server 8000   # depois abra http://localhost:8000

No celular, o microfone só funciona por **https** (por exemplo, GitHub Pages).

## Testes

    node --test testes/test.js
