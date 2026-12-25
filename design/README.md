# design/

O [DESIGN.md](../DESIGN.md) traz o que vale para toda tela e o índice. Aqui fica um arquivo de regras por tela ou área, mais os dados abaixo.

| Arquivo                              | O que é                                                                                                                                                       |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [tokens.json](tokens.json)           | Tokens em JSON: cores dos três temas (lidas do código), marca, tipografia, espaço, raio, sombra e movimento. Gerado; não edite à mão.                         |
| [gerar-tokens.mjs](gerar-tokens.mjs) | Gera o `tokens.json`. `node design/gerar-tokens.mjs` regrava; `node design/gerar-tokens.mjs --check` falha se estiver desatualizado.                          |
| [inventario.md](inventario.md)       | O que existe hoje em cada superfície (Desktop, iOS, Android, CLI, extensão, servidor, e-mails), com arquivo e linha, e a lista de inconsistências conhecidas. |

Arte de marca (logo, mascote, Mexeriquinhas, figurinhas) não é copiada para cá: ela fica em [../brand/](../brand/) e segue [../brand/LICENCA-DA-ARTE.md](../brand/LICENCA-DA-ARTE.md). Captura de referência que entrar aqui usa só dado fictício.
