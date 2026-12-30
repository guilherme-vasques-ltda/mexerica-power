# Galeria interna de situações do Desktop

A galeria usa os cartões de aprovação, fila e recuperação de rascunho do Desktop com dados fictícios. As ações mudam a prévia aberta. **Reiniciar cenário** volta ao estado inicial.

## Abrir e compartilhar uma prévia

Com as dependências do repositório instaladas, rode em `apps/desktop`:

```sh
node_modules/.bin/vite --config test-fixtures/galeria/vite.config.mjs
```

Abra [a galeria local](http://127.0.0.1:52477/) e escolha **Cenário**, **Tema** e **Largura**. Use **Copiar endereço** para enviar a combinação a quem estiver rodando a mesma versão da galeria, por exemplo [aprovação vencida em 360 px, tema claro](http://127.0.0.1:52477/?scenario=approval-expired&theme=light&width=360).

| Cenários                                          | Parâmetro `scenario`                                             |
| ------------------------------------------------- | ---------------------------------------------------------------- |
| Aprovação aguardando, com erro ou vencida         | `approval-waiting`, `approval-error`, `approval-expired`         |
| Fila aguardando, sem conexão, com erro ou vencida | `queue-waiting`, `queue-offline`, `queue-error`, `queue-expired` |

O tema aceita `light` ou `dark`. A largura da prévia aceita `360` ou `720` pixels. Cada endereço abre o estado inicial. Os botões simulam respostas, mudanças na fila e recuperação de rascunho na memória do navegador. A galeria roda no endereço local e fica fora da distribuição do Desktop.

## Testar e capturar

Em outro terminal, também em `apps/desktop`, faça uma captura em PNG ou execute o roteiro do navegador. Use em `CHROME` o caminho para o Chromium instalado na sua máquina.

```sh
node --test test-fixtures/galeria/address.test.mjs
CHROME=/usr/bin/chromium node test-fixtures/galeria/browser.mjs
CHROME=/usr/bin/chromium node test-fixtures/galeria/browser.mjs --capture /tmp/galeria.png \
  '?scenario=approval-error&theme=dark&width=720'
```
