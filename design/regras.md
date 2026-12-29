# Acessibilidade, temas, arte, anti slop e exceções

Parte do design system. Princípios, cores e checklist: [DESIGN.md](../DESIGN.md). Leia quando criar tela nova, mexer em arte ou precisar abrir uma exceção.

## 8. Acessibilidade

- **Contraste (WCAG 2.2 AA):** texto normal 4,5:1, texto grande e ícone que informa 3:1. Os tokens de texto passam em todos os temas (ex.: `text.tertiary` sobre a folha: 6,70:1 no escuro, 6,30:1 no claro). `apps/desktop/src/lib/themeContrast.test.ts` e `railIconContrast.test.ts` medem; quem cria par novo de cor acrescenta a medida no teste.
- `line.control` tem contraste baixo de propósito (1,25 a 1,46:1); por isso um controle nunca depende só da borda para ser visto. No estilo Clássico, campo, checkbox e interruptor desligado ganham a linha de foco.
- **Foco visível sempre:** `:focus-visible` com `line.focus` (anel interno de 1 px no escuro; contorno de 2 px no claro em linha da lateral e no compositor). Nunca `outline: none` sem um substituto.
- **Teclado:** tudo que se faz com o mouse se faz com o teclado. Ordem de Tab segue a leitura. Esc fecha diálogo e menu e devolve o foco para quem abriu. Um controle que espera a própria mudança ser salva não recebe `disabled`, que tira o foco: use `focusableWhenDisabled` no `Button` ou `aria-disabled`, e ignore o segundo toque. Se o controle some, o foco vai para o próximo passo do mesmo bloco. Atalhos aparecem em `Kbd` e na ajuda de atalhos.
- **Nome acessível:** todo botão só de ícone tem `label`; imagem que informa tem texto alternativo; decorativa é escondida (`aria-hidden`, `accessibilityHidden(true)`, `contentDescription = null`).
- **Anúncios:** mudança importante que não move o foco é anunciada (`apps/desktop/src/mexerica/a11y/announce.ts`).
- **Cor nunca sozinha:** status tem texto ou ícone junto; gráfico tem rótulo.
- **Alvo de toque:** 44 pt no iOS, 48 dp no Android; 24 px no mínimo no Desktop.
- **Texto que cresce:** iOS com Dynamic Type, Android em sp. O layout não corta texto no maior tamanho comum.
- **Movimento reduzido:** ver 3.8.
- Terminal: a CLI respeita o tema do terminal (cores ANSI nomeadas) e não depende só de cor para dizer sucesso ou erro (há símbolo).

## 9. Claro e escuro

- O Desktop segue a escolha da pessoa (sistema, claro ou escuro; o padrão é o sistema) e pinta o escuro antes de ler a escolha. O iOS e o Android seguem o sistema.
- Toda tela é conferida nos dois temas (e, no Desktop, também no estilo Clássico) antes do PR.
- No escuro o Laranja é a ação; no claro a ação é o laranja queimado. Não use o mesmo hex nos dois.
- Uma ilha `.theme-dark` fica escura nos dois temas (ex.: terminal, prévia).
- Imagem e logo com fundo transparente são conferidos sobre os dois fundos.
- Sombra no claro é tom de tinta e leve; no escuro é preta e mais funda, com um fio claro (`--surface-hairline`) para separar.

## 10. Arte, mascote e marca

- Arte em `brand/` segue [brand/LICENCA-DA-ARTE.md](../brand/LICENCA-DA-ARTE.md): Mexeriquinhas (pelúcia 3D) são Apache-2.0; logo, mascote, símbolo, ícone do app, figurinhas e cenas de feltro têm direitos reservados e só são usados dentro da Mexerica.
- Qual arquivo de logo usar: `brand/assets/logo/LEIA-ME.txt`.
- Mexeriquinhas no app: `MexeriquinhaImage` e `mexeriquinhas.ts`. Os quadros têm significado: `livre`, `piscar`, `trabalhando`, `precisa-resposta`, `dormindo`, `erro`. Use o quadro que corresponde ao estado real.
- Páginas que o navegador mostra no fim da entrada do Desktop (`electron/auth/pages.ts`): uma coluna centralizada com a Mexeriquinha de feltro do estado (`brand/assets/login/mexeriquinha-feliz.png` no sucesso, `-pensativo` quando falta um passo, `-preocupado` na falha), título curto, no máximo uma frase do que fazer, o botão primário "Voltar ao Mexerica" (`mexerica://open`) e "Pode fechar esta aba." em `text.tertiary`. Seguem o sistema claro/escuro pelos tokens. Os e-mails de segurança usam um cartão branco só, título igual ao assunto e o "Não foi você?" separado por fio, sem caixa dentro do cartão.
- Não gere arte nova de marca dentro de um PR de UI. Arte nova entra com origem registrada em `brand/ARTE-HASHES.tsv` e regra de uso no `LICENCA-DA-ARTE.md`.
- Ilustração genérica de banco de imagens, desenho "rabisco" em SVG e mascote de terceiros não entram.

## 11. Anti slop: faça e não faça

"Slop" é a cara de interface gerada sem decisão: padrões que aparecem em qualquer produto quando ninguém escolheu nada. Estas regras valem para pessoas e agentes. Quando uma delas parece atrapalhar um caso real, a exceção vai escrita no PR e, se ficar, na seção 12.

| Não faça                                                             | Faça                                                                     |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Gradiente roxo, azul ou rosa de fundo, em botão ou em texto          | Superfície lisa do tema; o Laranja só onde há ação ou seleção            |
| Texto com gradiente                                                  | Peso e tamanho                                                           |
| Emoji como ícone, marcador de lista ou status (🚀 ✅ 🔥 💡)          | Ícone Lucide ou nenhum ícone                                             |
| ✨ para "IA"                                                         | Ícone e verbo da ação                                                    |
| Cartão dentro de cartão                                              | Espaço e hierarquia de texto dentro de um só bloco                       |
| Grade de três cartões iguais com ícone, título e duas linhas         | Lista com o que importa primeiro, ou uma frase                           |
| Ícone em quadradinho colorido em cima de cada título                 | Título sozinho; ícone na linha, do tamanho do texto                      |
| Rótulo pequeno em caixa alta acima do título ("eyebrow")             | Só o título                                                              |
| Número enorme com rótulo pequeno como "dashboard" de enfeite         | O número dentro de uma frase, ou uma tabela                              |
| Sombra grande (`shadow-2xl`), sombra colorida, brilho                | As quatro sombras da seção 3.6                                           |
| Vidro e desfoque como decoração                                      | Superfície opaca; desfoque só em transição curta                         |
| Borda grossa colorida num lado de um cartão arredondado              | Fundo de seleção (`state.selected`) ou borda inteira                     |
| Cinza sobre fundo colorido                                           | `text.inverse` ou a tinta do próprio tom                                 |
| Tudo centralizado                                                    | Alinhado à esquerda; centro só em vazio, boas-vindas e diálogo curto     |
| Uma fonte só, tudo do mesmo tamanho e peso                           | A escala da seção 3.3, com contraste de peso entre título e texto        |
| Tamanho de fonte quebrado novo (10,5, 11,5, 13,5 px)                 | Um tamanho da escala                                                     |
| `p-[7px]`, `rounded-[9px]`, hex na tela                              | Token, escala de espaço e de raio                                        |
| Texto de preenchimento, promessa vaga, "Bem-vindo ao futuro"         | O que a função faz, em uma frase                                         |
| "Clique aqui", "OK", "Enviar" genérico                               | Verbo + objeto: "Enviar convite"                                         |
| Erro "Algo deu errado"                                               | O que falhou e o que fazer                                               |
| Modal para tudo                                                      | Diálogo só para interromper ou confirmar; o resto na própria tela        |
| Spinner de tela cheia                                                | Esqueleto com a forma do conteúdo                                        |
| Animação em tudo, quique, elástico, entrada em cascata em toda seção | Um movimento curto onde ajuda a entender; respeito ao movimento reduzido |
| Dado inventado em captura ("+327% de produtividade")                 | Dado fictício plausível, rotulado como exemplo                           |
| Nome cru de ferramenta, `mcp__`, id de modelo, stack trace           | Rótulo traduzido e estado em palavras                                    |
| Ilustração genérica ou de terceiros                                  | Mexeriquinha certa para o estado, ou nada                                |
| Mono como fantasia de "técnico"                                      | Mono só para código, caminho e dado                                      |

Como conferir rápido: `rg -n "bg-gradient|from-purple|from-violet|shadow-2xl|text-\[(10\.5|11\.5|13\.5)px\]|#[0-9a-fA-F]{6}" <arquivos do PR>` e olhe cada resultado.

## 12. Exceções aceitas

- **Barra de 3 px à esquerda da linha selecionada na lateral** (`ardosia.css`, claro e Clássico): é a marca de seleção da lista, testada para contraste, e não um enfeite de cartão. Não copie para cartão.
- **Gradientes funcionais:** máscara de rolagem (`header-edge`, `modalScroll`, `--t-scroll-fade-*`), sombra de coluna fixa de tabela, barra de uso com limite (`UsageBar`) e o degradê do avatar padrão. São efeito com função, não decoração.
- **Cor de terceiros** dentro do logo ou do botão oficial de um serviço (ex.: o botão do provedor na tela de ligar conta) segue o guia daquele serviço.
- **Bolha da mensagem da pessoa** usa cores fixas no escuro (`#2E343B` com `#F3F4F6`, 11,42:1) para ficar igual em toda conversa.
- **Caixas de ação por Agente no Linear** (`mexerica/connector-accounts/BotVerbs.tsx`): as quatro caixas (Ler, Criar, Editar, Comentar) gravam na hora ao marcar ou desmarcar, sem diálogo de confirmação; a chave do Agente continua sendo a ação que liga ou desliga todas de uma vez. A exceção existe porque cada caixa é uma permissão independente e de baixo risco, reversível com um clique.
