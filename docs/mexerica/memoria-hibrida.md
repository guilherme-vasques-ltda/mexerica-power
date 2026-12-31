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

### Servidor de teste com Compose

O arquivo opcional `deploy/mexerica/memory.compose.yml` seleciona uma imagem separada com Node e o modelo. A imagem normal continua em Alpine. Use um projeto de teste com banco e credenciais próprios. A compilação precisa de acesso aos registros de pacotes e ao modelo. Ela valida o codificador como usuário sem privilégios, sem rede. O modelo fica dentro da imagem, com acesso somente para leitura pelo serviço.

Na pasta `deploy/compose` do ambiente de teste já configurado, inclua o arquivo extra em todas as operações. Em uma pilha que já usa outros arquivos, mantenha a lista atual e acrescente o de memória no final.

```sh
docker compose -f docker-compose.yml -f ../mexerica/memory.compose.yml build backend
docker compose -f docker-compose.yml -f ../mexerica/memory.compose.yml up -d --no-deps backend
```

Para manter essa escolha nas recriações, configure a mesma lista em `COMPOSE_FILE` no ambiente de teste. No Linux, por exemplo, use `docker-compose.yml:../mexerica/memory.compose.yml` quando esses forem os únicos dois arquivos. Reiniciar o contêiner conserva a configuração. Depois de uma troca de versão, reconstrua a imagem e confira o estado de cada réplica. Se o processo do modelo cair, as consultas continuam por texto. A primeira consulta elegível após o intervalo de 30 segundos tenta iniciar o modelo novamente.

Para voltar à imagem padrão, retire o arquivo extra da lista, reconstrua o backend e recrie somente esse serviço. O banco e os controles de memória permanecem no lugar. A busca local de projetos no Desktop tem configuração própria.

## Como saber se está funcionando

Cada pessoa vê o estado em **Memórias e instruções › Pessoal › Preferências de memória › Saúde da memória**: funcionando, preparando, desligada neste servidor ou indisponível agora. O estado vem de `semantic.status` em `GET /agent/memory-settings` (`ready`, `loading`, `off` ou `failed`) e vale para o processo que respondeu. Com mais de uma réplica, cada uma tem o seu.

No log do servidor, `memory.semantic_unavailable` aparece uma vez por queda do processo local, inclusive quando a pasta configurada não abre. `memory.semantic_fallback` conta as consultas que voltaram para o texto por prazo ou erro, no máximo uma linha a cada dez minutos: `fallbacks` desde a linha anterior e `total` desde a inicialização. Nenhum dos dois traz pergunta, memória, pessoa ou caminho. A memória de projeto do Desktop usa outro processo e não entra nesse estado.

## Como a consulta funciona

1. A aplicação aplica os filtros do leitor e do turno. Consultas literais como identificadores, caminhos, expressões entre aspas e comandos seguem o caminho textual. A ausência do modelo, a inicialização, a fila cheia ou uma falha de inferência também permitem continuar por texto.
2. O MongoDB procura palavras no conjunto permitido. Em fatos e Playbooks, a busca textual expande expressões antes de retirar palavras comuns em português e inglês. No caderno, se nenhum registro contém todas as palavras, a ferramenta pode tentar mais uma busca com termos da pergunta e equivalentes conhecidos. Ela só consulta o mesmo caderno autorizado e devolve até cinco itens. Essa segunda tentativa não muda o filtro manual da Central nem lê conversas anteriores. O ramo semântico considera, por coleção, até 1.024 registros elegíveis mais recentes, ou 128 no uso automático. O limite contém o custo de ler e comparar os vetores sem um servidor de busca adicional.
3. Um registro sem vetor é indexado na própria consulta, até 12 por vez e 1.800 caracteres somados, ou dois e 450 caracteres no automático. Cada entrada contribui com até 450 caracteres. **Nas primeiras buscas após a ativação, a cobertura semântica é parcial.** Registros mais antigos que a janela continuam pesquisáveis por texto. Não há varredura de outras contas em segundo plano.
4. A similaridade por cosseno precisa atingir 0,50 nas buscas explícitas, 0,60 no uso automático e 0,55 em métodos e arquivos de projeto. Depois do corte, a utilidade marcada, a presença no perfil e a data podem ajudar a ordenar os candidatos do MongoDB. O sistema combina posições por Reciprocal Rank Fusion. Cada lista contribui com `1 / (60 + posição)`, começando em zero. Empates favorecem o texto.
5. O servidor confere novamente acesso e versão ao gravar um vetor e ao devolver os registros. A atualização condicional nunca recria uma linha que desapareceu. A fila aceita oito pedidos incluindo o que está em execução. Os prazos para o modelo são 160 ms no uso automático, 450 ms nas consultas explícitas, 350 ms em métodos e 500 ms no Desktop. Esses prazos não incluem todo o acesso ao banco ou ao disco.

## Dados e manutenção

O campo interno `hybridVector` guarda a identificação do modelo, o hash do trecho e 384 valores float32 codificados em base64. A escolha de manter o vetor no próprio registro permite aplicar as permissões e exclusões sem sincronizar uma segunda base. Um vetor é dado derivado sensível. Proteja o banco e suas cópias de infraestrutura com o mesmo cuidado dado ao texto.

O campo fica fora das respostas, dos backups de bot e do arquivo de migração da equipe. A aplicação descarta vetores inválidos ou de outro modelo e recalcula quando o texto muda. A edição e o esquecimento invalidam a cópia correspondente. A expiração, a pausa e a ocultação retiram o registro da busca sem exigir apagar a memória original. Não há armazenamento permanente dos vetores das perguntas.

Veja o [ensaio reproduzível](../../apps/backend/scripts/memory-eval/README.md) para medir acertos, consultas sem resposta e custo de inicialização em uma réplica isolada de teste.

## Continuação de assunto em trabalho privado

No Power, `MEXERICA_MEMORY_RECALL_SUBJECT` vem ligado. Defina `false` no servidor para voltar à
seleção automática pela pergunta original. A continuação atende afirmações diretas como «Sobre a
campanha Aurora.» e perguntas em português sobre aprovação, prazo, responsabilidade e orçamento.
Usa o nome completo de um cliente, projeto ou campanha. Em seguimentos como «E quem aprova?»,
consulta até três mensagens humanas do mesmo dono, no mesmo trabalho privado, dentro de 15 minutos.
Uma pergunta direta com outro nome passa a usar esse novo assunto. Se a pergunta diz «desse
projeto», a referência exige um projeto ao longo de toda a sequência.

A busca compara o tipo e o nome completo no título e no texto da lembrança. Quando os limites do
nome são claros, «campanha horizonte norte» também encontra «Campanha Horizonte Norte». Acentos
e ordem das palavras continuam importantes. Em «Quem é o dono dessa entrega?», a busca por
palavras prioriza o responsável. «Até quando precisamos entregar?» procura o prazo.

Antes de ordenar os candidatos e limitar a checagem a 128, a consulta exige uma menção compatível
com o nome completo. Isso evita que centenas de variantes mais recentes como «Horizonte Norte
2026» escondam «Horizonte Norte». A checagem final ainda exclui referências ambíguas, nomes
incompletos e registros que misturam entidades. Valem as mesmas regras para lembranças antigas,
sem precisar salvá-las novamente. Os resultados por
palavras e por sentido usam os mesmos registros conferidos. A pergunta original continua no
codificador. Se só houver uma lembrança pertinente, ela ocupa uma vaga. A outra fica livre.

Consultas comuns continuam pela busca original. Uma continuação reconhecida sem assunto recente
e confirmado, inclusive quando o histórico está indisponível, usa só os perfis fixos autorizados.
O mesmo vale quando há mais de um assunto possível, falta um registro do assunto certo ou a
checagem do registro falha. Os controles de
memória, consentimento, visibilidade e os limites de dois resultados relevantes e seis perfis
continuam em vigor. Nomes só em palavras-chave, sufixos com pontuação que deixam a identificação
incerta e menções em falas repassadas não confirmam um assunto.

### Ensaio local

`routes-memories-recall.mongo.test.ts` usa MongoDB e a seleção automática real. Compara 30 conversas
sintéticas em cinco situações e mais 12 perguntas sobre nomes compostos. Cada conversa roda pela
busca por palavras e pelo fluxo híbrido, com um codificador determinístico local. A métrica é a
presença da lembrança correta entre as duas relevantes, além da presença de outro assunto.

| Situação                                                          | Antes | Com o assunto |
| ----------------------------------------------------------------- | ----- | ------------- |
| Pergunta curta com um assunto, acerto entre as duas primeiras     | 4/6   | 6/6           |
| Troca explícita, acerto entre as duas primeiras                   | 6/6   | 6/6           |
| Outro assunto apareceu em casos com alvo definido                 | 18/18 | 0/18          |
| Pergunta sobre dois assuntos possíveis trouxe lembrança relevante | 6/6   | 0/6           |
| Correção ou retirada ficou fora                                   | 6/6   | 6/6           |
| Restrições de privacidade impediram a seleção                     | 6/6   | 6/6           |
| Nome composto, acerto entre as duas primeiras                     | 0/12  | 12/12         |
| Outro assunto no ensaio com nomes compostos, busca por palavras   | 9/12  | 0/12          |
| Outro assunto no ensaio com nomes compostos, busca híbrida        | 12/12 | 0/12          |

Os testes adicionais incluem duas rodadas admitidas na mesma sessão, ausência do alvo, títulos
parecidos, nomes que também são de pessoas e quatro lembranças do mesmo cliente com assuntos
separados, incluindo o prazo mais antigo. Os números medem o conjunto sintético, com o resultado
do codificador simulado e sem chamada paga. A qualidade das respostas e a latência em produção
ficam fora desse ensaio.
