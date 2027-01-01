# Drive, Documentos, Wiki e memória dos bots

O Drive é o armazenamento do Power. Documentos é o editor de Markdown. A Wiki da equipe aponta para revisões aprovadas por pessoas. Essas três telas usam o mesmo documento. Cada revisão tem seu próprio arquivo. Salvar um texto do chat cria uma cópia pessoal que continua disponível mesmo depois de excluir a conversa.

Para usar uma página publicada ou um documento próprio nas tarefas de um sistema, veja [Memória de projeto e perfil pessoal](memoria-de-projeto.md).

## Uso no Desktop

Na barra principal, **Drive** aparece após o servidor confirmar o acesso na conta e equipe atuais. Nesse atalho, escolha **Pessoal**, **Equipe**, um grupo ou um bot e percorra as pastas pelo caminho ou por **Voltar**. Onde a pessoa pode gravar, há **Nova pasta**, **Enviar arquivo** (vários de uma vez, ou arrastados do computador para a pasta aberta), **Importar** e **Novo documento**. O menu de cada pasta, arquivo e documento permite abrir, baixar, renomear, mover, compartilhar e excluir, conforme a permissão. Quem só lê não vê essas ações. Ao trocar de equipe, a página não carrega os dados da anterior; se o acesso for removido, o atalho e o conteúdo somem quando o app verifica novamente. Em servidores antigos sem essa confirmação, o atalho não aparece. Um projeto pode ter um atalho para uma pasta da Equipe, que abre nessa mesma vista; veja [Projetos](projetos.md#pasta-no-drive).

### Pastas

Uma pasta vazia existe de verdade. Cada Drive pessoal, de equipe e de grupo começa com seis pastas, no idioma de quem paga pelo espaço: Documentos, Planilhas, Imagens, Áudios e vídeos, Recebidos e Entregas. Um Drive que já existia as recebe uma única vez, sem mudar o que tem. Renomeadas ou excluídas, elas não voltam. O Drive de um bot mantém as pastas fixas dele, e as novas ficam dentro de **Gerados**.

Renomear ou mover uma pasta leva tudo o que está nela e exige poder editar cada documento. Excluir exige poder gerenciar cada documento: os arquivos vão para a lixeira, os documentos são arquivados e as páginas publicadas a partir dela saem da Wiki. Para recuperar um arquivo, escolha **Lixeira** no seletor de estado e use **Restaurar**.

### Biblioteca completa

Na biblioteca completa de Drive, Documentos e Wiki:

1. Em **Drive**, selecione seu espaço pessoal, uma equipe, um grupo ou um bot. Crie pastas, envie arquivos ou escreva documentos. Pastas como `Projetos/Lançamento` organizam o espaço e herdam suas permissões. Para separar clientes, escolha um espaço com os participantes corretos.
2. Em **Documentos**, crie um texto, importe um arquivo UTF-8 em `.md` ou `.txt`, use um modelo ou faça uma cópia. Para aproveitar um resultado Markdown do chat, clique em **Salvar no Drive**. A janela lembra até 128 vínculos recentes por identificação de conta, equipe e versão do artefato. Outra janela ou uma sessão reiniciada pode criar outra cópia.
3. Edite o Markdown e confira a prévia. No Desktop, o modo **Visual** edita listas de tarefas, listas e tabelas simples sem escrever Markdown: cada item é um campo com a caixa de seleção, quando for tarefa, e cada célula é um campo. Enter cria o próximo item ou desce uma célula, Backspace num item vazio o remove, e é possível colar várias linhas numa lista ou células de uma planilha numa tabela. O restante do documento aparece como na prévia, com **Editar texto** para abrir o trecho. Os botões do topo inserem uma lista de tarefas, uma lista, uma tabela ou um texto. O documento continua sendo Markdown: trocar de modo não muda nada, e só o trecho editado é reescrito. Documentos só de leitura ou arquivados não têm o modo Visual. O espaço pessoal salva após 850 ms sem digitação. Nos outros espaços, use **Salvar**. O histórico permite comparar versões e restaurar uma antiga criando uma nova. Se outra pessoa salvou primeiro, o editor conserva o rascunho e pede uma decisão. Num documento pessoal, o Desktop oferece **Reunir as duas edições** quando cada lado mexeu em partes diferentes: a tela mostra o que mudará na versão atual antes de gravar. Se os dois mexeram na mesma parte, ela mostra os dois textos lado a lado. Uma cópia local de recuperação dura apenas na sessão dessa janela, quando o navegador permite.
4. Selecione um trecho para comentá-lo ou fazer uma pergunta ao seu bot. O comentário fica associado à versão e à citação. A pergunta é inserida no campo de mensagem sem apagar o que já estava escrito. Verifique o texto e o destinatário antes de enviar.
5. Confira todo o documento e confirme **Publicar na Wiki**. A equipe inteira poderá ler a versão atual. Para publicar uma versão antiga, restaure, confira e publique. A busca considera o título e o texto publicados, ignora caixa e acentos e reconhece flexões comuns em português. Exige todas as palavras consultadas.
6. Continue editando. A Wiki mantém o texto aprovado até nova publicação. **Retirar da Wiki** ou **Arquivar** remove a publicação. Restaurar o documento não o republica. Cópias e mensagens já enviadas permanecem com seus destinatários. Exporte individualmente o Markdown para guardar uma cópia fora do Power.

## Salvar um arquivo de um Capitão do Capy

No Desktop, na conversa com um Capitão pela sua própria conexão do Capy, cada arquivo que ele entregou aparece embaixo da mensagem, com nome, tamanho e **Salvar no Drive**. A janela mostra o nome, de quem veio, a versão quando o Capy informa uma e a pasta do seu Drive pessoal. Escolher **Salvar** é a confirmação. A cópia vai só para o seu Drive: não há destino de equipe, grupo ou Agente, nem link público.

Salvar de novo a mesma entrega devolve o mesmo arquivo, com **Já está no seu Drive**. Uma cópia na lixeira não impede salvar outra. Se o nome, o tamanho ou a versão mudaram desde que a janela abriu, nada é salvo: a janela mostra os dados novos e pergunta de novo.

Nos detalhes do arquivo aparecem o nome do Capitão, a versão e quando foi salvo. **Abrir conversa** só aparece enquanto a sua conexão ainda alcança aquele Capitão. A cópia é sua e continua abrindo mesmo sem acesso à origem.

A função precisa do armazenamento dos Bots ligado e compartilhado. O operador pode desligá-la com `MEXERICA_CAPY_FILES=false`. Em servidor antigo, a conversa fica como antes.

## Públicos e limites de autoridade

- **Pessoal.** O dono compartilha com pessoas da equipe e seus próprios bots como leitores ou editores. Humanos com acesso veem o histórico e os comentários. Apenas editores humanos comentam. Publicar exige que o dono possa escrever na equipe. A saída ou remoção da pessoa retira suas publicações pessoais, limpa suas concessões e revoga o acesso que outros donos lhe deram.
- **Equipe.** Membros leem. Editores e administradores editam, gerenciam e publicam. Um administrador também pode retirar pela Wiki uma publicação pessoal sem abrir seu original. A confirmação vale apenas para aquela publicação, mesmo se alguém publicar a mesma versão novamente.
- **Grupo.** O acesso acompanha as permissões do canal. O criador e o dono do canal podem gerenciar enquanto puderem escrever. Conversas individuais com bots ficam fora da lista.
- **Bot.** O dono acessa os documentos de seu bot. A ferramenta de edição exige a versão esperada e um único trecho literal. Ferramentas de bots não permitem publicar, compartilhar, ler comentários ou inspecionar versões antigas.
- **Recuperação.** Ao arquivar um grupo ou bot, o dono atual do espaço ainda pode abrir seus documentos em **Documentos → Arquivados**, exportar ou duplicar. O espaço arquivado não aceita edições. Quem perdeu acesso ao grupo não herda essa recuperação por ter criado o documento.
- **Promoção para a Wiki.** Para divulgar material de um grupo ou bot, crie uma cópia pessoal, revise o público e confirme. O texto publicado explica a política aprovada. Trechos recuperados nunca concedem acesso, autorização para ferramentas ou permissão para agir em nome de alguém.

## Se o documento não abrir

Se o arquivo ficar indisponível e o servidor ainda responder, abra o documento. Ao lado da mensagem de erro, o dono pode **Revogar** uma concessão por vez e quem gerencia a publicação pode retirá-la da Wiki. Cada ação pede confirmação. O administrador também pode retirar uma página a partir da própria Wiki. Tente abrir de novo para voltar a editar quando o arquivo estiver disponível. Revogar o acesso ao documento e retirar a versão publicada são ações independentes.

## Onde ficam os documentos

Cada revisão fica no lugar de quem paga pelo espaço: o dono do documento pessoal, o dono do bot, o dono do grupo ou o dono da equipe. Primeiro vale o armazenamento próprio que essa pessoa conectou na equipe. Sem ele, a revisão vai para o computador dela que roda o Mexerica (Desktop ou CLI), na pasta `~/.mexerica/storage`. O documento de um bot vai para o computador em que o bot roda. Um documento continua no computador que já usa, e um documento novo segue os outros documentos da mesma pessoa na equipe. Se ela tiver mais de um computador ligado e nenhum documento ainda, o servidor pede para escolher e não adivinha.

Quem paga guarda o texto de todos que escrevem no espaço: o dono da equipe guarda os documentos da equipe, e o dono do grupo, os do grupo. Se o dono de um grupo sai da equipe ou apaga a conta, nada novo vai para o lugar dele. O grupo passa a ser pago pelo dono da equipe e fica só para leitura, com `payerLeft: true`, até os documentos mudarem de lugar. O servidor guarda só o catálogo: título, pasta, versões, autoria, permissões e onde está cada revisão. Ele não guarda o texto. O bucket gerenciado pelo operador só recebe documentos com `MEXERICA_DRIVE_MANAGED=true`, para quem contratou esse bucket. O disco do próprio servidor só recebe documentos com `MEXERICA_DRIVE_SERVER_DISK=true`, para servidor próprio. Sem armazenamento conectado e sem computador, criar ou salvar é recusado com `drive_no_place`.

Quando o computador que guarda o documento está desligado, a lista continua aparecendo e abrir responde `drive_host_offline`. O Desktop mostra o motivo e pede para tentar quando o computador estiver ligado, em Documentos, na navegação do Drive e ao criar. Um computador com versão antiga responde `drive_host_outdated`, e mais de um computador sem escolha responde `drive_choose_host`. O servidor anuncia esse comportamento com `driveOwnPlace: true`.

No Desktop, com um servidor que anuncia `driveOwnPlace`, o documento aberto mostra uma linha discreta com o lugar (nuvem própria, computador e o nome dele, armazenamento do serviço ou este servidor). Ao criar o primeiro documento com mais de um computador ligado, o Desktop lista os computadores da pessoa (`GET /teams/:teamId/drive/hosts`) e repete a criação com o escolhido, sem perder o rascunho. Só o pagador escolhe, e a escolha vale enquanto ele não tiver documento em computador na equipe. Quando os documentos da equipe estão no computador do dono, a lista de Documentos avisa o dono para conectar uma nuvem. Com servidor antigo, nada disso aparece.

## Mudar de lugar

Quem paga pelo documento pode trazê-lo para o próprio lugar: no editor, use **Mover para o meu lugar** (no grupo cujo dono saiu, o botão aparece ao lado do aviso). O servidor copia cada revisão, publicação e comentário, confere tamanho e sha256 de cada cópia e só então troca o documento para as cópias, numa única gravação. Se a origem estiver desligada, nada muda e a resposta é `drive_host_offline`; uma cópia que não confere dá `drive_move_mismatch`. As cópias antigas ficam guardadas até a pessoa confirmar **Apagar cópias antigas**. Depois da mudança, o grupo volta a aceitar escrita, e nada novo vai para quem saiu. A migração de armazenamento do bot (S6) também leva os documentos quando o destino pode guardá-los. O servidor anuncia isso com `driveMove: true`; o Desktop esconde os botões quando o servidor não anuncia.

## Ativação e compatibilidade

O servidor precisa de MongoDB com transações e das opções existentes `MEXERICA_BOT_STORAGE=true` e `MEXERICA_BOT_STORAGE_SHARED=true`. Para guardar documentos no computador da pessoa, ligue também `MEXERICA_BOT_STORAGE_DEVICE=true`; para o armazenamento próprio, `MEXERICA_BOT_STORAGE_S3=true`. O Desktop anuncia o recurso quando `GET /agent/mexerica-storage/capabilities` retorna `botStorageDocuments: true`. Atualize API e Desktop juntos. Desligar o compartilhamento oculta as entradas e bloqueia as rotas do Drive sem apagar dados. Isso também afeta o compartilhamento de arquivos já existente. Não há migração de dados externos ou instalação de um novo provedor.

Cada revisão íntegra consome cota. O histórico retido continua contando depois do arquivamento. O editor aceita 250.000 caracteres, título de 160 caracteres, oito níveis de pastas, 50 concessões e 500 comentários por documento. O Desktop envia arquivos de até 100 MiB, respeitando o limite do servidor e o espaço livre. Arquivos e regras de acesso privados ficam fora do ZIP da equipe.

## Consultas dos bots

Peça ao bot para consultar a Wiki e citar a versão usada. O bot consulta a página quando aciona a ferramenta de busca ou leitura. Em grupo interno ele só recebe a publicação. O texto pode orientar uma resposta sobre procedimentos da empresa. Ele nunca autoriza o bot a realizar uma ação.

Um agendamento individual do dono pode consultar a memória da equipe enquanto estiver ativo. A memória pessoal e a gravação de aprendizados ficam bloqueadas nesse caso. Eventos externos sem canal e lotes com origens misturadas ficam sem acesso à memória.

## Retenção

O número da versão aumenta em toda gravação. Para evitar uma cópia permanente a cada pausa, salvamentos automáticos pessoais do mesmo autor substituem o rascunho automático anterior por até 15 minutos a partir do início da janela. A numeração do histórico pode pular. Mantêm-se até 20 revisões automáticas anteriores. Publicar ou comentar protege a versão. Gravações manuais e edições de bot também são preservadas. Ao atingir o limite de 1.000 revisões anteriores, duplique o documento para continuar. Essa proteção evita descartar decisões humanas por falta de espaço na linha do MongoDB.

Consulte a [arquitetura, contratos, decisões e guia de testes](drive-arquitetura.md).

## Conferir resultados de uma página publicada

Em **Configurações → Você → Minhas páginas → Conferências de páginas**, selecione uma página aberta por link e escolha **Acompanhar resultados**. Registre o objetivo, diga como mede e se espera que o número aumente ou diminua. Escolha de duas a seis páginas públicas semelhantes da mesma equipe que já estavam no ar no início do período.

As conferências ficam pendentes em Minhas páginas 14 e 28 dias após a data da revisão publicada. Em cada retorno, preencha as contagens que você tem autorização para consultar, usando a mesma medida e os intervalos mostrados na tela. Deixe um campo sem medição em branco. Digite zero quando a contagem medida for zero.

Quando chega o prazo, o Berga deixa um aviso privado na Caixa de entrada da equipe com o botão **Minhas páginas**. O aviso respeita Foco, horário de silêncio e Não perturbe. Se a publicação mudar ou sair do ar, a Caixa retira o lembrete e o histórico continua em Minhas páginas.

Escolha **Revisar** para comparar a variação da página com a média das páginas semelhantes. Páginas que mudaram ficam de fora. A comparação exige cobertura dos dois períodos, uma base maior que zero e pelo menos duas páginas comparáveis, cobrindo metade ou mais das páginas selecionadas. Uma revisão da página que já mudou fica sem conclusão. Um indício de melhora não diz o que causou a mudança. Salve a sua decisão para consultar no histórico privado.

Se o resultado mudar antes de salvar, escolha **Revisar** de novo. As medidas e a decisão digitadas continuam no formulário enquanto você confere a nova comparação.

Este recurso está disponível no Desktop com um servidor compatível. O administrador pode desligá-lo com `MEXERICA_PAGE_OUTCOMES=false`.

## Comparar duas propostas de Página no Desktop

Quando seu Agente oferecer duas propostas privadas para a mesma Página, clique em **Comparar propostas** no cartão. Abra A e B e escolha a opção que quer aproveitar. Por exemplo, escolha B, volte a ver A e escreva “Use B com a foto de A”. Se nenhuma servir, deixe a escolha em branco e diga o que deve mudar.

Clique em **Preparar resposta privada** para conferir o rascunho com as duas versões na conversa com o Agente. Você decide quando enviá-lo. Se o preparo falhar e surgir uma terceira versão, tente novamente no mesmo cartão para continuar com A e B e sua observação. Se uma versão ficar indisponível, peça um novo par ao Agente. Publicar continua sendo um passo separado. A comparação depende dos comentários privados de Páginas estarem ativos no servidor.
