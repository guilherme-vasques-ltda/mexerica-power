<!-- Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE. -->

# Memória híbrida

Uma pessoa pergunta “Como desfazer uma compra?” e a documentação da API do Titanos fala em “refund”. A busca textual ajuda com nomes e termos exatos. O modelo multilíngue transforma pergunta e trechos em vetores de 384 números. A proximidade entre os vetores ajuda a localizar uma formulação diferente da mesma ideia. A aplicação combina as duas listas e entrega as fontes ao agente.

O recurso muda a **recuperação** de informações já autorizadas. Continuam valendo as [preferências de memória](memoria.md), a revisão humana, as regras de esquecimento e os limites de contexto. Uma correspondência é uma pista. Confira a fonte antes de assumir que uma regra continua vigente.

## Onde funciona

- **Servidor**. A ferramenta `memory_get` pesquisa fatos pessoais, da equipe e resumos de Playbooks conforme o escopo do turno. Só título e sinais de uso de um Playbook entram no modelo. Os casos que lhe deram origem continuam sujeitos às regras de visibilidade.
- **Lembranças automáticas**. Só concorrem as memórias pessoais que a pessoa autorizou para uso por relevância. O limite continua em dois itens. Os seis espaços do perfil fixo continuam sob controle da pessoa.
- **Bot e canal**. Só entram registros ativos do caderno que o leitor pode ver. Se o bot vai responder a um grupo, todos os leitores precisam estar cobertos. Uma mudança de público durante o cálculo invalida a consulta.
- **Métodos**. A busca compara até oito métodos pessoais aprovados, com até 200 caracteres por método. As três comprovações e a aprovação vigente continuam obrigatórias para a devolução. Abrir uma Skill por nome usa a identificação exata.
- **Desktop**. Dentro do [projeto selecionado](memoria-de-projeto.md), o aplicativo alterna entre os repositórios e as decisões locais para comparar até 15 trechos de até 510 caracteres de `README.md`, `docs/**/*.md` e decisões. Os vetores duram uma consulta. `AGENTS.md`, `CLAUDE.md`, Wiki, Drive e referências compartilhadas conservam as regras existentes. O modelo local não recebe esses documentos externos. Os trechos selecionados podem entrar no contexto enviado ao agente, como na busca textual.

## Ativação opcional

Cada instalação funciona de forma independente. Para buscar memórias guardadas no servidor, configure o backend. Para comparar arquivos locais de projeto, configure o Desktop no computador que os lê. Uma instalação só no servidor mantém a busca local do Desktop em modo textual.

Em cada máquina, use uma pasta nova, privada, **fora de qualquer repositório**, com diretório pai existente. A partir da raiz do código, execute uma vez com Node 24 ou superior e npm disponíveis.

```bash
node apps/backend/scripts/memory-eval/setup.mjs "$HOME/.mexerica-memory-minilm"
export MEXERICA_MEMORY_ENCODER_DIR="$HOME/.mexerica-memory-minilm"
```

Defina a variável absoluta no ambiente do processo que vai iniciar o serviço ou o Desktop e reinicie esse processo. O comando `export` vale para os processos iniciados naquele shell. A pasta contém código executável. Restrinja a escrita ao responsável pela instalação. Nunca aponte para uma pasta editável por bots, colaboradores do projeto ou conteúdo importado.

O instalador baixa o runtime separado do aplicativo e cinco arquivos do modelo `Xenova/paraphrase-multilingual-MiniLM-L12-v2` na revisão `2c4055b1`. A instalação usa `npm ci --ignore-scripts` com as versões e hashes SHA-512 de toda a árvore de dependências em `encoder-lock.json`. O instalador confere o tamanho e o SHA-256 de cada arquivo do modelo e testa a inicialização offline. Salva o caminho absoluto do Node no arquivo `node-path.txt`. A instalação foi validada em Linux x64 com Node 24, CPU e cerca de 600 MiB em disco. É necessário manter um Node compatível e as bibliotecas nativas de ONNX Runtime disponíveis no mesmo ambiente. Só o instalador precisa de acesso à rede.

O aplicativo inicia um processo local por processo hospedeiro. O filho usa o modelo quantizado em CPU e se comunica por entrada e saída padrão, sem herdar as variáveis do aplicativo. As permissões do Node restringem as leituras comuns à instalação e impedem a escrita e a criação de subprocessos. O ONNX exige um módulo nativo, de modo que essas permissões têm limites. Para ambientes restritos, aplique também isolamento pelo sistema operacional e bloqueie a saída de rede do codificador. A inferência offline depende da configuração da biblioteca. Não há download automático na inicialização. A codificação não envia dados a um provedor remoto. O código da aplicação não registra o texto nem os vetores em logs.

Para voltar ao modo textual, remova a variável e reinicie. Para atualizar o runtime ou o modelo, prepare outra pasta, troque a configuração e reinicie. A instalação anterior pode ser removida depois que seus processos tiverem parado. Desligar o recurso preserva as memórias e os vetores existentes.

## Como saber se está funcionando

Cada pessoa vê o estado em **Memórias e instruções › Pessoal › Preferências de memória › Saúde da memória**: funcionando, preparando, desligada neste servidor ou indisponível agora. O estado vem de `semantic.status` em `GET /agent/memory-settings` (`ready`, `loading`, `off` ou `failed`) e vale para o processo que respondeu. Com mais de uma réplica, cada uma tem o seu.

No log do servidor, `memory.semantic_unavailable` aparece uma vez por queda do processo local, inclusive quando a pasta configurada não abre. `memory.semantic_fallback` conta as consultas que voltaram para o texto por prazo ou erro, no máximo uma linha a cada dez minutos: `fallbacks` desde a linha anterior e `total` desde a inicialização. Nenhum dos dois traz pergunta, memória, pessoa ou caminho. A memória de projeto do Desktop usa outro processo e não entra nesse estado.

## Como a consulta funciona

1. A aplicação aplica os filtros do leitor e do turno. Consultas literais como identificadores, caminhos, expressões entre aspas e comandos seguem o caminho textual. A ausência do modelo, a inicialização, a fila cheia ou uma falha de inferência também permitem continuar por texto.
2. O MongoDB procura palavras no conjunto permitido. Na busca híbrida de fatos e Playbooks, o ramo textual reduz coincidências apenas por palavras comuns em português e inglês. O ramo semântico considera, por coleção, até 1.024 registros elegíveis mais recentes, ou 128 no uso automático. O limite contém o custo de ler e comparar os vetores sem um servidor de busca adicional.
3. Um registro sem vetor é indexado na própria consulta, até 12 por vez e 1.800 caracteres somados, ou dois e 450 caracteres no automático. Cada entrada contribui com até 450 caracteres. **Nas primeiras buscas após a ativação, a cobertura semântica é parcial.** Registros mais antigos que a janela continuam pesquisáveis por texto. Não há varredura de outras contas em segundo plano.
4. A similaridade por cosseno precisa atingir 0,50 nas buscas explícitas, 0,60 no uso automático e 0,55 em métodos e arquivos de projeto. Depois do corte, a utilidade marcada, a presença no perfil e a data podem ajudar a ordenar os candidatos do MongoDB. O sistema combina posições por Reciprocal Rank Fusion. Cada lista contribui com `1 / (60 + posição)`, começando em zero. Empates favorecem o texto.
5. O servidor confere novamente acesso e versão ao gravar um vetor e ao devolver os registros. A atualização condicional nunca recria uma linha que desapareceu. A fila aceita oito pedidos incluindo o que está em execução. Os prazos para o modelo são 160 ms no uso automático, 450 ms nas consultas explícitas, 350 ms em métodos e 500 ms no Desktop. Esses prazos não incluem todo o acesso ao banco ou ao disco.

## Dados e manutenção

O campo interno `hybridVector` guarda a identificação do modelo, o hash do trecho e 384 valores float32 codificados em base64. A escolha de manter o vetor no próprio registro permite aplicar as permissões e exclusões sem sincronizar uma segunda base. Um vetor é dado derivado sensível. Proteja o banco e suas cópias de infraestrutura com o mesmo cuidado dado ao texto.

O campo fica fora das respostas, dos backups de bot e do arquivo de migração da equipe. A aplicação descarta vetores inválidos ou de outro modelo e recalcula quando o texto muda. A edição e o esquecimento invalidam a cópia correspondente. A expiração, a pausa e a ocultação retiram o registro da busca sem exigir apagar a memória original. Não há armazenamento permanente dos vetores das perguntas.

Veja o [ensaio reproduzível](../../apps/backend/scripts/memory-eval/README.md) para medir acertos, consultas sem resposta e custo de inicialização em uma réplica isolada de teste.

## Ensaio de continuidade de assunto em trabalho privado

O piloto `MEXERICA_MEMORY_RECALL_SUBJECT` fica desligado por padrão. Em perguntas curtas
em português como «E quem aprova?», o servidor pode consultar a última mensagem humana
do mesmo trabalho privado. O piloto só usa a menção direta a uma única campanha de nome
simples. Trocas explícitas, mensagens repassadas e referências ambíguas seguem a consulta
original. A pista só reordena lembranças que já têm termos em comum com a pergunta. A busca
por sentido recebe a pergunta original e usa o mesmo orçamento de chamadas.

O teste `routes-memories-recall.mongo.test.ts` compara 30 conversas sintéticas no MongoDB
usando o mesmo caminho de seleção automática. São seis pares de campanhas em cinco situações.
Cada conversa roda com e sem a pista, primeiro por palavras e depois no fluxo híbrido com
vetores determinísticos locais. As duas primeiras lembranças relevantes contam para a medição.

| Situação                                              | Antes            | Com a pista                                |
| ----------------------------------------------------- | ---------------- | ------------------------------------------ |
| Um assunto, pergunta curta                            | 4/6              | 6/6                                        |
| Troca explícita, novo assunto entre os dois primeiros | 6/6              | 6/6                                        |
| Dois assuntos possíveis                               | Seleção original | Mesma seleção, sem escolher uma referência |
| Três correções e três retiradas excluídas             | 6/6              | 6/6                                        |
| Seis restrições de privacidade impediram a seleção    | 6/6              | 6/6                                        |

Os resultados da seleção coincidiram nos dois modos. Uma execução local levou 6,8 s incluindo
preparação dos dados. A média por consulta, contando os bloqueios, foi de 27,9 → 27,7 ms por
palavras e de 38,0 → 34,5 ms no fluxo híbrido. A medição cobre a seleção no conjunto sintético,
com codificação simulada gratuitamente. A qualidade das respostas, outros formatos de pergunta
e a latência em produção ficam fora dessa medição. A opção exige ativação pelo operador.
