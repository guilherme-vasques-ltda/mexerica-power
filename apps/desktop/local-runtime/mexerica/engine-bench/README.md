# Bancada de prova do motor (12 × 7)

Script avulso que prova, num computador de verdade, que o motor de fundo do Mexerica (o Cua Driver que o app traz em `local-runtime/`) mexe num app sem tirar o computador da pessoa:

1. abre a calculadora do sistema sem trazê-la para a frente (no Mac);
2. digita `1`, `2`, `×`, `7` e `=`, uma chamada por tecla, todas em modo de fundo (`delivery_mode: background`);
3. confere três coisas:
   - **resultado:** um `84` sozinho aparece na árvore de acessibilidade da calculadora e não estava lá antes;
   - **cursor:** o ponteiro do mouse não andou nem 1 px;
   - **app da frente:** o app que estava na frente continua na frente.

Também mede o tempo, em ms, de cada uma das cinco chamadas. O relatório só traz o resultado numérico e os tempos, nunca o conteúdo da tela.

Roda só com Node (ESM, sem dependências) e não precisa do app aberto. Não usa rede, não pede `sudo`, não instala nada e não muda preferência do sistema.

## Como rodar

Use uma sessão gráfica real e desbloqueada, com a pessoa na frente da tela. Não rode por um shell remoto sem tela (SSH, sessão de serviço): sem área de trabalho, a calculadora não abre e a bancada sai com 2.

### Mac

Com o Mexerica instalado em `/Applications`, o driver é achado sozinho. O processo que roda o Node (o Terminal, por exemplo) precisa da permissão de Acessibilidade em Ajustes do Sistema > Privacidade e Segurança; a bancada só confere, não muda nada.

```sh
node apps/desktop/local-runtime/mexerica/engine-bench/engine-bench.mjs
```

A calculadora abre atrás das outras janelas. Deixe outro app na frente antes de rodar.

### Windows

Com o Mexerica instalado para o usuário, o driver fica em `%LOCALAPPDATA%\Programs\Mexerica\resources\local-runtime\cua-driver.exe` e é achado sozinho.

```powershell
node apps\desktop\local-runtime\mexerica\engine-bench\engine-bench.mjs
```

No Windows a calculadora abre na frente. A bancada espera até 20 s para a pessoa clicar em outra janela, e usa essa janela como o app da frente. Se ninguém clicar (ou com `--no-wait`), a verificação do app da frente é pulada.

### Linux (GNOME)

Não há app instalado de onde tirar o driver: passe `--driver`. O GNOME não informa o app da frente, então essa verificação é sempre pulada. O resultado só conta se a árvore mostrar a linha do histórico da conta; sem ela, é pulado.

### Outro driver

```sh
node engine-bench.mjs --driver /caminho/para/cua-driver
```

## Opções

| Opção               | O que faz                                                                                                                                       |
| :------------------ | :---------------------------------------------------------------------------------------------------------------------------------------------- |
| `--driver PATH`     | Usa este `cua-driver` em vez do que vem no app instalado.                                                                                       |
| `--json`            | Imprime um único objeto JSON: `checks`, `timings`, `driverVersion`, `platform`, `summary`, `verdict` e `exitCode` (e `error` quando não rodou). |
| `--keep-open`       | Deixa a calculadora aberta no fim. Sem ela, a bancada fecha a calculadora com `kill_app`.                                                       |
| `--no-wait`         | No Windows, não espera o clique em outra janela (o app da frente é pulado).                                                                     |
| `--virtual-display` | Ainda não suportado: sai com 2 e explica. A tela virtual do driver existe só no Mac e não foi ligada à bancada.                                 |
| `--help`            | Mostra a ajuda.                                                                                                                                 |

## Códigos de saída

| Código | Quando                                                                                                                                                                |
| :----- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `0`    | Nenhuma verificação falhou (pulos são permitidos).                                                                                                                    |
| `1`    | Alguma verificação falhou.                                                                                                                                            |
| `2`    | A bancada não rodou: driver ausente, permissão negada, calculadora que não abriu ou não foi achada, ferramenta do driver faltando, driver que caiu ou opção inválida. |

## O que é PULOU

PULOU quer dizer que a bancada não conseguiu medir aquela verificação, e diz o motivo (árvore ilegível, `84` já estava na tela, driver que não marca o app da frente, ninguém clicou no Windows). **Pulado nunca conta como aprovado**: o relatório mostra quantas passaram, quantas falharam e quantas pularam, e a bancada não inventa PASSOU nem FALHOU.

## Testes

`engine-bench.test.mjs` roda em `pnpm test` (em `apps/desktop`) com um driver falso, um script Node executável que fala o mesmo MCP. Para rodar só esta bancada:

```sh
node --test apps/desktop/local-runtime/mexerica/engine-bench/engine-bench.test.mjs
```

## Arquivos

- `engine-bench.mjs`: a linha de comando (opções, caminho do driver, saída).
- `bench.mjs`: os passos contra o driver.
- `mcp-client.mjs`: cliente MCP mínimo por stdio (JSON-RPC 2.0, uma linha por mensagem).
- `verdict.mjs`: a lógica pura (leitura das respostas, verificações, relatório).
- `fake-driver.mjs`: o driver falso dos testes.

## Veja também

- [Bancada de latência do Skyberga Rápido (F0)](../../../scripts/mexerica/README.md#bancada-de-latência-do-skyberga-rápido-skyberga-benchmjs), que mede os roteiros da bancada Practice.
