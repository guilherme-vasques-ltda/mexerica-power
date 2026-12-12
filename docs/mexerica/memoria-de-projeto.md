# Memória de projeto e perfil pessoal

Um projeto no Mexerica representa um sistema. **Titanos** pode reunir o site, a API e o aplicativo em três repositórios. Uma tarefa de layout trabalha na pasta do site e pode usar uma decisão tomada durante o desenvolvimento da API. **Mexerica** tem seu próprio conjunto de pastas, notas e decisões.

A memória é o que o Mexerica sabe sobre o projeto para ajudar nas próximas tarefas da pessoa. Para os repositórios do GitHub que a equipe inteira usa, veja [Projetos com repositórios do GitHub](projetos.md). Os documentos oficiais continuam onde seus autores os mantêm. Esta função só lê as fontes e nunca faz commit, publica na Wiki ou cria uma cópia do repositório no Drive.

Com a [memória híbrida](memoria-hibrida.md) habilitada no Desktop, a busca compara também o sentido da pergunta com as decisões e os trechos de documentação do projeto. Isso permite, por exemplo, perguntar em português sobre um procedimento descrito em inglês. Os vetores desses arquivos ficam na memória do processo durante a consulta.

## Criar e experimentar

1. Em **Tarefas → Adicionar projeto → Agrupar pastas**, escolha até oito pastas locais. Dê um nome ao sistema. **Escolher pasta** mantém o fluxo simples de uma pasta avulsa.
2. Ative **Usar a memória do projeto em tarefas privadas**. A opção começa desligada. Em **Notas privadas do projeto**, registre o objetivo do sistema, suas tecnologias ou uma orientação que vale para todas as pastas. Salve.
3. No ícone de cérebro do projeto, abra **Ver fontes**. Confira o resumo e a lista de arquivos lidos por pasta. Um aviso indica uma leitura parcial. Se o Drive estiver habilitado, também é possível vincular um documento pessoal próprio e uma página publicada da Wiki.
4. Use **+** ao lado de Titanos. Com várias pastas, escolha onde a tarefa vai trabalhar. Escolher a API define a pasta de trabalho daquela tarefa. As demais pastas continuam como fontes de contexto.
5. Em uma resposta concluída, clique em **Salvar na memória do projeto**. Escolha o projeto, reduza a resposta à decisão que vale guardar e confirme. Por exemplo, “A API calcula os descontos. Web e aplicativo apenas exibem o valor retornado”. Abra uma tarefa na pasta web e pergunte onde calcular os descontos.
6. Reabra **Decisões do projeto** para corrigir ou remover uma decisão. Uma decisão guarda data e identificadores da tarefa e da resposta. Salvar novamente a mesma resposta atualiza o registro. O limite é de 24 decisões de 500 caracteres por projeto e uma nota de 800 caracteres.

Desativar o uso da memória mantém o agrupamento, os vínculos e as anotações. Remove os resumos derivados locais. **Remover projeto** apaga do catálogo o agrupamento, as notas, os vínculos e as decisões. As tarefas, pastas e fontes originais continuam disponíveis. As tarefas existentes voltam a seguir o agrupamento por caminho.

## Usar em outro computador ou com colegas

Por padrão, agrupar pastas cria somente um projeto local. Para compartilhar uma parte dele, abra **Configurações → Memórias → Projetos → Criar projeto sincronizado**. Comece com um texto em branco ou use **Escolher texto local para copiar** para trazer um nome, uma nota ou uma decisão por vez. Revise o que será enviado e use **Salvar e sincronizar**. Por padrão, só o proprietário tem acesso. Se escolher leitores ou editores em **Quem tem acesso** durante a criação, eles recebem acesso assim que você salvar. Só o proprietário gerencia permissões e exclui a cópia do servidor.

Em cada computador, agrupe as pastas locais correspondentes e use **Vincular um projeto sincronizado** no editor do projeto. Assim, a API em um computador e a interface em outro podem consultar as mesmas decisões do Titanos. O vínculo usa um identificador e permissões próprios. Um nome igual, uma pasta ou o acesso ao Drive não dão acesso à memória compartilhada.

Cada consulta elegível lê o texto vigente com a sessão da pessoa. Se o servidor estiver indisponível ou o acesso tiver sido retirado, o Desktop dispensa a parte compartilhada. Não existe cópia de contingência da nota sincronizada no catálogo local. A sincronização do projeto não inclui automaticamente caminhos, arquivos nem rascunhos privados. A execução da tarefa usa o caminho de trabalho e o modelo selecionado pode receber nomes das pastas, resumos, anotações e trechos de arquivos locais elegíveis. Uma alteração concorrente exige reabrir o projeto e revisar a versão atual.

Cada pessoa pode ser proprietária de até 100 projetos sincronizados por equipe, com até 40 colaboradores por projeto, 800 caracteres de notas e 24 decisões de até 500 caracteres. Excluir a cópia sincronizada preserva os arquivos e as notas locais. Apagar o agrupamento local preserva a cópia no servidor. Para conhecer pausa, tarefas temporárias e outros escopos, veja [Memórias no Mexerica](memoria.md).

## O que se atualiza sozinho

- O Desktop verifica as fontes ao salvar um projeto ativo, consultar as fontes e atender uma solicitação elegível. O resumo por pasta usa o primeiro parágrafo útil de `README.md` e uma projeção de `package.json` com nomes de pacotes, linguagem e bibliotecas reconhecidas. A impressão digital do conteúdo evita gerar o mesmo resumo novamente. A leitura é local, sem modelo adicional.
- O índice de consulta considera também `docs/**/*.md`, `AGENTS.md` e `CLAUDE.md` da raiz escolhida. As orientações destes dois últimos arquivos só acompanham tarefas da própria pasta. O Mexerica seleciona trechos em tempo de consulta. O texto de cada arquivo permanece na origem.
- A seleção procura termos no nome, no título e no corpo, ignorando diferenças de caixa e acentuação. Dá prioridade à pasta ativa em empates. Decisões revisadas e orientações da pasta têm prioridade mínima. O bloco inteiro tem até 5.300 caracteres e até cinco trechos distintos, com indicação de fonte. Saudações curtas conhecidas, confirmações, mensagens sem texto e comandos iniciados com `/` dispensam a consulta do projeto.
- Ao retirar uma página da Wiki, excluir um arquivo ou perder acesso a uma fonte, a próxima consulta deixa de usá-la. As notas e decisões que você escreveu ou confirmou têm ciclo de vida próprio. Revise-as quando uma decisão mudar. Uma conclusão da IA só vira decisão permanente com sua confirmação.

## Limites de leitura e confiança

Cada pasta precisa ser escolhida pelo seletor nativo. Uma pasta só pode pertencer a um projeto por conta, servidor e equipe no dispositivo. O Desktop verifica a identidade da pasta e do repositório. Renomear ou substituir uma pasta pode exigir remover o vínculo antigo e selecionar a nova localização. Uma pasta com o mesmo nome em outro computador não recebe a memória.

- Em Git, entram arquivos regulares rastreados. A pasta de trabalho pode fornecer edições em andamento. Outra pasta Git só contribui com conteúdo que coincide com o commit atual na branch registrada na primeira leitura ativa. Outra árvore de trabalho da mesma origem e subpasta fica de fora enquanto a primeira está ativa. Não há checkout, download, execução de scripts de pacote ou escrita no índice Git.
- Pastas sem Git usam os arquivos presentes. A leitura limita cada pasta a 128 arquivos, 128 KiB por arquivo e 2 MiB no total. O leitor ignora links, arquivos ocultos, nomes sensíveis e conteúdo com sinais comuns de credenciais. A filtragem é heurística. Escolha apenas pastas e documentos que possam ser usados com o modelo selecionado.
- O vínculo com o [Drive](drive.md) guarda identificadores. A leitura autenticada verifica a propriedade do documento pessoal e pede a versão publicada da Wiki. Indisponibilidade, perda de acesso ou retirada da publicação fazem o Desktop pular aquela referência na consulta atual. O vínculo continua no catálogo. O rascunho privado da página nunca é usado como alternativa. Um documento que o Drive guarda em outro computador fica indisponível enquanto esse computador estiver desligado ou desatualizado, e a consulta segue sem ele.
- O agente recebe esses dados como referências sem autoridade para aprovar ações ou ampliar permissões. O modelo selecionado recebe os trechos e pode citá-los. A aplicação não acrescenta o bloco recuperado à mensagem original do usuário. Desativar a memória afeta consultas futuras. Não apaga conteúdo já recebido pelo modelo, mantido pelo provedor ou incluído em respostas.

## Perfil pessoal

Na tela de memórias pessoais, cada registro elegível do provedor nativo tem um controle de **Busca automática de memórias em tarefas privadas**. A escolha vale para aquela pessoa e equipe, inclusive em tarefas de projetos diferentes.

- **Somente na busca** é o padrão. O registro fica disponível para consulta explícita.
- **Quando for relevante** permite usar registros de até 1.000 caracteres. A seleção automática traz até dois por interseção de termos com a pergunta, com suporte a acentos, algumas flexões do português e segmentação de texto asiático.
- **Incluir no meu perfil** permite manter até seis fatos de 400 caracteres cada nas tarefas privadas elegíveis. Uma preferência de idioma pode morar aqui. Uma regra exclusiva da API do Titanos pertence às notas do Titanos.

Ao remover ou substituir um registro, seu uso automático é desfeito. Restaurá-lo exige nova escolha para reativar a inclusão. Os registros limitados a uma sessão ficam fora desses controles.

## Estrutura e decisões

- **Catálogo local.** Em `apps/desktop/electron/project-memory/`, `catalog.ts` grava sob `userData/project-memory/` um JSON por hash de servidor, usuário e equipe. Cada projeto tem identidade e revisão próprias. A escrita troca o arquivo inteiro e recusa edições desatualizadas. O arquivo contém caminhos, referências, resumos e textos privados em claro, sob as permissões da conta do sistema operacional. O hash identifica o catálogo e não cifra o conteúdo. O limite é de 100 projetos. O catálogo fica neste computador. O compartilhamento opcional cria uma cópia separada no servidor com os textos que você escolheu.
- **Execução.** Em `apps/backend/src/lib/claude-code-preview/private-task.ts`, o servidor confirma o autor, a equipe, a sessão, a execução e o público antes de permitir a entrega. Apenas mensagens diretas do dono em tarefas privadas são elegíveis. Canais, bots, tarefas compartilhadas, automações, retomadas e origens externas ficam de fora dessa inclusão automática. As ferramentas de busca já existentes mantêm suas próprias regras.
- **Projeto.** O servidor ainda exige o dispositivo local do dono, a sessão associada e o caminho de trabalho exato. Em `electron/main/local-runtime/project-transport.ts`, o Desktop consome uma autorização temporária do protocolo ACP e insere o contexto antes da pergunta. A operação abandona a inclusão em caso de cancelamento, troca de conta ou demora superior a 1,5 segundo. Após a leitura local, as consultas à Wiki, ao documento pessoal e ao projeto sincronizado rodam em paralelo com limite de 750 ms por consulta. Se os arquivos estiverem inacessíveis, a tarefa pode continuar sem a memória.
- **Pessoa.** O perfil usa os registros nativos no MongoDB. O endpoint autenticado `PUT /agent/memories/:id/recall?scope=personal&teamId=…` aceita `off`, `profile` ou `relevant` no campo `mode`. Índices parciais limitam o custo aos registros habilitados e impedem que duas inclusões concorrentes ocupem a mesma vaga. O backend pode acrescentar o perfil também em uma tarefa privada gerenciada, sem acesso ao catálogo local do projeto.
- **Compatibilidade.** Atualize API e Desktop juntos. O agrupamento funciona sem o Drive. A documentação do Drive descreve como habilitar as fontes opcionais. Não há dependência de embeddings ou de um serviço externo para indexar as pastas.

## Como verificar

Os testes em `apps/desktop/electron/project-memory/` usam pastas temporárias, repositórios Git e árvores de trabalho reais. Cobrem a separação de projetos, edição, troca de conta, mudanças de branch e descarte de fontes. O teste de serviço simula o seletor e o Drive. Os testes de `project-transport` verificam a entrega ao agente, o cancelamento e o descarte de respostas tardias. `ProjectEditor.test.tsx` exercita a interface com IPC simulado.

No backend, `private-task.test.ts` e `chat-personal-memory.test.ts` verificam o público. `routes-memories-recall.mongo.test.ts` usa um MongoDB de teste para verificar sessões, concorrência de vagas, acesso e revogação. Para uma conferência manual, repita o exemplo de descontos em uma tarefa do Mexerica e confira que a decisão do Titanos ficou fora do contexto enviado.

## Referências de produto

O desenho considera os [projetos com múltiplos repositórios do Capy](https://docs.capy.ai/projects), o [espaço privado do Drive](https://docs.capy.ai/drive) e as [instruções por repositório](https://docs.capy.ai/instructions). O Mexerica mantém os registros revisados em seu próprio catálogo local e usa os documentos vinculados só durante a consulta.
