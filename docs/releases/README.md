# Preparar um release

## Novidades

Toda versão do Desktop leva as próprias novidades. Você escreve uma vez, e o mesmo texto aparece na janela **Novidades** do app, no release do GitHub e na [página de Novidades](https://docs.mexerica.app/pt-br/changelog).

Os arquivos ficam em `apps/desktop/src/mexerica/whats-new/releases/`.

**Em cada PR que a pessoa percebe:** acrescente um item em `next.json`. Se o arquivo não existir, crie:

```json
{ "items": [{ "kind": "new", "text": { "en": "…", "pt-BR": "…" } }] }
```

- `kind`: `new` (Novo), `improved` (Melhorado) ou `fixed` (Corrigido).
- `text`: uma ou duas frases simples, nos 21 idiomas do app. Diga o que a pessoa pode fazer, como em [textos.md](../../design/textos.md). Nome de botão ou tela vai entre `**`, igual ao que aparece no app naquele idioma.

**No PR que sobe a versão** em `apps/desktop/package.json`:

1. Renomeie `next.json` para `<versão>.json` e acrescente `"date": "AAAA-MM-DD"`, o dia em que a versão sai. Mudou o dia, mude aqui antes de montar o app.
2. Compare com o que entrou desde a última versão publicada: complete o que falta, junte itens repetidos e ponha os novos primeiro.
3. Acrescente a linha da versão em `index.ts`, na mesma pasta.
4. Confira, dentro de `apps/desktop`: `node --test scripts/release-news.test.ts`.

Sem isso, o PR da versão falha nos testes do Desktop e a montagem do app para antes de assinar ou enviar qualquer arquivo. A mensagem diz a versão, o item e o idioma que faltam.

Depois que a versão estiver no ar:

- **GitHub:** o rascunho do release já usa essas novidades.
- **Site:** no ramo que o rascunho abre no repositório `docs`, rode daqui `node scripts/mexerica/release-news.mjs <versão> <pasta do docs>`. O comando escreve a entrada em todos os idiomas que têm a página.

Não crie `docs/releases/desktop/<versão>.md` para versões novas: os que existem são de antes das novidades no app e, quando há um, ele vale para o GitHub e o site no lugar delas.
