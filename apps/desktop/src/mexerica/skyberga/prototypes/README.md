# Protótipos do Skyberga (Onda A)

Quatro páginas HTML que desenham o que o [`UI_SPEC.md`](../UI_SPEC.md) descreve, com os tokens reais
do Mexerica. **Não são código de produção** e não entram no app.

| Página                    | O que mostra                                                                |
| ------------------------- | --------------------------------------------------------------------------- |
| `01-hud-states.html`      | O HUD nos sete estados e nos erros, nos temas escuro e claro.               |
| `02-show-me-overlay.html` | O overlay do Mostre-me sobre um app, com a anatomia do anel e o pré-clique. |
| `03-point-and-ask.html`   | Apontar e Pedir: rastro, escudo e a conferência local do recorte.           |
| `04-settings-panel.html`  | Configurações do Skyberga.                                                  |

## Como abrir

Abra qualquer página no navegador, a partir desta pasta. Elas leem:

- a Nunito de `apps/desktop/node_modules/@fontsource-variable/nunito` (rode a instalação do Desktop
  antes; sem ela, o navegador usa a Nunito instalada no sistema ou a fonte padrão);
- o Berga e a logo direto de `brand/assets/`.

Tire a classe `still` do `<body>` para ver o pulso do anel e a linha de estado em movimento. Ligue
“Reduzir movimento” no macOS para ver a versão parada.

## O que é de verdade e o que é cenário

- **De verdade:** cores, fonte, raios, tamanhos e textos do HUD, dos cartões, do overlay, do popup
  e das Configurações.
- **Cenário:** a barra de menus, o Dock, a planilha, o painel da loja e a tela do banco. Existem
  só para mostrar o Skyberga sobre fundos claros e escuros.
- As teclas são desenhadas com ícones para sair igual em qualquer sistema. No app, o `Kbd` escreve
  os símbolos do macOS.

`skyberga.css` copia os valores de `packages/design-tokens/src/tokens.mjs`. Se um token mudar lá,
este arquivo fica para trás: no app, use sempre as classes do Tailwind.
