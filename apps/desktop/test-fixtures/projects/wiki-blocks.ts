import { at } from './wiki-common'

import type { WikiBlock } from '../../shared/mexerica/project-wiki.ts'

const block = (
  id: string,
  pageId: string,
  heading: string | undefined,
  text: string,
  extra: Partial<WikiBlock> = {},
): WikiBlock => ({
  id,
  page: pageId,
  ...(heading ? { heading } : {}),
  text,
  by: 'ai',
  sources: [],
  ...extra,
})

export const blocks: WikiBlock[] = [
  block(
    'comecando-lead',
    'comecando',
    undefined,
    'A Mexerica Power é um espaço de trabalho para equipes usarem Agentes de inteligência artificial no mesmo chat, com aplicativos e recursos organizados em um só lugar. Entender o caminho entre uma pessoa, uma [Conversa](wiki:conversas) e um Agente ajuda a acompanhar o restante do material.',
  ),
  block(
    'comecando-caminho',
    'comecando',
    'O caminho de uma tarefa',
    'O pedido nasce de uma pessoa, de um Agente ou de uma automação. Ele entra numa [Conversa](wiki:conversas) ou num canal, o Agente trabalha e o resultado volta para o mesmo lugar, onde a equipe acompanha e decide o próximo passo.\n\n```mermaid\nflowchart LR\n  a["Pessoa pede"] --> b["Conversa ou canal"]\n  b --> c["Agente trabalha"]\n  c --> d["Resultado no chat"]\n```',
  ),
  block(
    'comecando-palavras',
    'comecando',
    'As primeiras palavras',
    '**Agente** é quem trabalha com uma conta de provedor de IA escolhida pela equipe. **Conversa** é o espaço de mensagens com um Agente ou com um grupo. **Trabalho** é o pedido isolado que um Agente realiza. **Projeto** reúne repositórios e instruções de um sistema. **Berga** coordena especialistas, e a **Torre de controle** acompanha esse trabalho.\n\nPara entender o produto, comece por [O que é a Mexerica Power](wiki:o-que-e) e confira as [Palavras do dia a dia](wiki:vocabulario). Quem quer ver o uso antes dos detalhes pode seguir para [O que as pessoas fazem](wiki:uso), e quem prefere o mapa geral encontra em [Aplicativos e recursos](wiki:partes) as partes que formam a Mexerica.',
  ),
  block(
    'o-que-e-lead',
    'o-que-e',
    undefined,
    'A Mexerica Power reúne pessoas, Agentes e recursos num só lugar. O trabalho aparece no Desktop, no celular e no navegador, e cada pessoa acompanha o que está acontecendo sem perder o contexto.',
  ),
  block(
    'vocabulario-lead',
    'vocabulario',
    undefined,
    'Algumas palavras aparecem em todas as telas. Elas ajudam a distinguir quem faz o trabalho, onde a conversa acontece e o que fica guardado no projeto.',
  ),
  block(
    'vocabulario-lista',
    'vocabulario',
    'Palavras do dia a dia',
    '- **Agente**: assistente com conta, instruções e acessos próprios.\n- **Conversa**: espaço de mensagens com um Agente ou com um grupo.\n- **Trabalho**: pedido isolado que um Agente realiza.\n- **Projeto**: repositórios e instruções de um sistema.\n- **Berga**: coordenador que divide um resultado em etapas.',
  ),
  block(
    'uso-lead',
    'uso',
    undefined,
    'O dia a dia na Mexerica Power gira em torno de pedir, acompanhar e responder. As pessoas conversam com Agentes, compartilham canais e decidem o que precisa da atenção humana.',
  ),
  block(
    'uso-comuns',
    'uso',
    'As atividades mais comuns',
    '- Conversar com um Agente em particular ou com várias pessoas e Agentes num grupo.\n- Pedir um trabalho pontual e acompanhar o andamento dele na barra lateral.\n- Resolver perguntas, aprovações e menções na [Caixa de entrada](wiki:caixa-entrada).\n- Reunir repositórios e instruções num projeto e abrir trabalhos dentro dele.\n- Organizar listas, contatos e notas em [Minhas tarefas, Pessoas e Notas](wiki:areas-pessoais).\n- Delegar trabalho ao [Berga](wiki:berga) e acompanhar as etapas na [Torre de controle](wiki:torre).',
  ),
  block(
    'conversas-lead',
    'conversas',
    undefined,
    'Uma Conversa reúne mensagens com um Agente ou com um grupo de pessoas e Agentes. O histórico fica guardado na barra lateral e continua disponível quando você volta para ela.',
  ),
  block(
    'conversas-voltar',
    'conversas',
    'Voltar e continuar',
    'Quando você fechar o aplicativo, a Conversa continua guardada na barra lateral e pode ser reaberta depois. Para guardar uma cópia, use **Baixar conversa** no menu Mais ações. O arquivo registra quem escreveu, quando e os nomes dos anexos.',
  ),
  block(
    'conversas-canais',
    'conversas',
    'Canais compartilhados',
    'Um canal reúne a equipe e os Agentes em volta de um assunto. Cada mensagem mostra quem falou e qual Agente respondeu, e as menções levam o pedido para a [Caixa de entrada](wiki:caixa-entrada).',
  ),
  block(
    'trabalhos-lead',
    'trabalhos',
    undefined,
    'Um Trabalho é um pedido isolado que um Agente realiza até o fim. Ele tem estado próprio, aparece na barra lateral e abre uma conversa só dele quando precisa de acompanhamento.',
  ),
  block(
    'trabalhos-quem',
    'trabalhos',
    'Quem cria um Trabalho',
    'Um Trabalho nasce de um pedido numa Conversa, de uma automação ou da Caixa de entrada. A [Pergunta rápida](wiki:segundo-plano) não cria um Trabalho: ela devolve a resposta direto no chat.',
  ),
  block(
    'areas-lead',
    'areas-pessoais',
    undefined,
    'Minhas tarefas, Pessoas e Notas são três áreas privadas de cada pessoa dentro de uma equipe. Os dados ficam ligados à sua conta e aparecem nos seus aparelhos.',
  ),
  block(
    'caixa-lead',
    'caixa-entrada',
    undefined,
    'A Caixa de entrada reúne só o que precisa da sua resposta. Perguntas abertas, pedidos de aprovação, menções em canais e pedidos de colegas param ali até você decidir.',
  ),
  block(
    'caixa-itens',
    'caixa-entrada',
    'O que aparece na Caixa de entrada',
    'Aparecem ali as perguntas do Agente, os pedidos de aprovação de ferramentas e fluxos, as menções em canais compartilhados e os pedidos de colegas para usar o seu computador. Cada linha mostra a origem, a hora e o motivo.',
  ),
  block(
    'agentes-lead',
    'agentes',
    undefined,
    'A Mexerica Power trabalha com Agentes de inteligência artificial e com o Berga, que coordena especialistas. Ao redor deles ficam recursos que organizam o trabalho: instruções, acessos, automações e Loops.',
  ),
  block(
    'agentes-fluxo',
    'agentes',
    'Um Agente no seu fluxo',
    'Um Agente recebe o pedido, executa o trabalho com as ferramentas permitidas e devolve o resultado na [Conversa](wiki:conversas). Ele pode trabalhar sozinho, em canais com a equipe ou dentro de um [Trabalho](wiki:trabalhos) isolado. O [Berga](wiki:berga) entra quando o pedido precisa ser dividido entre especialistas.',
  ),
  block(
    'agente-lead',
    'o-que-e-agente',
    undefined,
    'Um Agente é um assistente que trabalha dentro da Mexerica Power usando a conta de um provedor de inteligência artificial escolhido pela equipe. Ele tem nome, rosto, instruções e acessos próprios, e aparece nas [Conversas](wiki:conversas) como um participante.',
    {
      sources: [{ kind: 'repo', repo: 'exemplo/operacao', paths: ['docs/agentes.md'] }],
    },
  ),
  block(
    'agente-como',
    'o-que-e-agente',
    'Como um Agente trabalha',
    'O Agente recebe a mensagem, decide os passos, usa as ferramentas permitidas e devolve o resultado no chat. Quando uma ação exige aprovação, ele mostra um cartão com o que pretende fazer. Ele não cria acesso novo: usa o computador, as conexões e os segredos que a pessoa liberou.\n\n```mermaid\nflowchart LR\n  a["Pessoa escreve"] --> b["Agente"]\n  b --> c["Ferramentas e conectores"]\n  b --> d["IA do provedor"]\n  c --> e["Resposta no chat"]\n```',
  ),
  block(
    'agente-onde',
    'o-que-e-agente',
    'De onde vem a inteligência',
    'Cada Agente roda com a conta de um provedor que a equipe já usa, como Claude Code, Codex, OpenCode, Grok Build, Antigravity ou Hermes. A mesma Conversa pode trocar de provedor ou continuar num computador diferente, com um resumo do que já aconteceu.',
  ),
  block(
    'agente-rosto',
    'o-que-e-agente',
    'Rosto, instruções e público',
    'Os Agentes usam os conjuntos de personagens 3D das Mexeriquinhas e podem ser pessoais, de um projeto ou compartilhados com a equipe. As instruções dizem como ele deve trabalhar, e as [Skills](wiki:skills) e conexões escolhidas definem o que ele alcança.',
    {
      sources: [
        { kind: 'repo', repo: 'exemplo/operacao', paths: ['docs/agentes.md', 'docs/skills.md'] },
        { kind: 'project' },
      ],
    },
  ),
  block(
    'segundo-lead',
    'segundo-plano',
    undefined,
    'Quando um pedido demora, o Agente pode continuar o trabalho em segundo plano e avisar no chat quando terminar. A pessoa fecha o notebook e encontra o resultado depois.',
  ),
  block(
    'segundo-pessoa',
    'segundo-plano',
    'Pedir agora e receber depois',
    'Escolha **Em segundo plano** na mensagem ou peça um Trabalho. Enquanto o Agente trabalha, a lista de trabalhos auxiliares mostra a árvore inteira e cada etapa aparece no [Trabalho](wiki:trabalhos) correspondente.',
    {
      by: 'ana',
      outdated: {
        at: at(1, 18, 5),
        reason: 'A parte sobre a lista lateral mudou depois da última atualização.',
        suggestion:
          'Escolha **Em segundo plano** na mensagem ou peça um [Trabalho](wiki:trabalhos). Enquanto o Agente trabalha, a barra lateral mostra os trabalhos auxiliares em três níveis e cada etapa aparece no Trabalho correspondente.',
      },
    },
  ),
  block(
    'permissoes-lead',
    'permissoes',
    undefined,
    'As permissões dizem o que um Agente pode abrir e usar sem perguntar. O resto depende do modo de aprovação da [Conversa](wiki:conversas) e dos acessos que a pessoa liberou.',
  ),
  block(
    'berga-lead',
    'berga',
    undefined,
    'O Berga é um coordenador que ajuda você a transformar um resultado em etapas e entrega essas etapas aos Agentes especialistas da equipe. Cada pessoa tem uma conversa privada com o Berga por equipe.',
  ),
  block(
    'berga-etapas',
    'berga',
    'Pedir um resultado',
    'Diga ao Berga o resultado que quer obter, por exemplo conferir se um contrato voltou e deixar dois horários para uma reunião. Ele consulta os especialistas, propõe quem faz cada parte e acompanha as etapas na [Torre de controle](wiki:torre).',
  ),
  block(
    'torre-lead',
    'torre',
    undefined,
    'A Torre de controle reúne as etapas de cada resultado do [Berga](wiki:berga). Quando falta um especialista ou uma conexão, a pendência aparece ali para você resolver.',
  ),
  block(
    'loops-lead',
    'loops',
    undefined,
    'Um Loop repete uma verificação ou rotina em um ritmo escolhido. Cada volta olha o que mudou e só avisa quando precisa da sua atenção.',
  ),
  block(
    'automacoes-lead',
    'automacoes',
    undefined,
    'Agenda, gatilhos e automações acordam um Agente sem ninguém escrever na hora. Um horário, um webhook ou um evento de uma conta conectada pode disparar uma rotina.',
  ),
  block(
    'automacoes-calendario',
    'automacoes',
    'Calendário e lembretes',
    'O Calendário reúne execuções de automações, próximas verificações de [Loops](wiki:loops), lembretes e tarefas pessoais. Mudar o horário de um evento do Google aparece na hora no Calendário.',
  ),
  block(
    'partes-lead',
    'partes',
    undefined,
    'Todos os aplicativos usam os mesmos recursos do servidor: o **Cofre** para segredos, as [Skills](wiki:skills) para instruções da equipe, os [conectores](wiki:conectores) para serviços externos e o Skyberga para ajudar na tela do macOS.',
  ),
  block(
    'skills-lead',
    'skills',
    undefined,
    'Uma Skill reúne um texto de instruções e, quando precisa, arquivos de apoio e scripts. A equipe pode manter Skills aprovadas para todos, e cada Agente também enxerga as do seu pacote.',
  ),
  block(
    'conectores-lead',
    'conectores',
    undefined,
    'Os conectores ligam serviços externos à equipe, e os servidores MCP oferecem ferramentas para os Agentes. Cada pessoa escolhe o que compartilha com cada Agente.',
  ),
  block(
    'dentro-lead',
    'dentro',
    undefined,
    'A Mexerica Power separa os aplicativos, o servidor e os runtimes dos Agentes para que a equipe acompanhe o trabalho de qualquer aparelho. Cada parte tem uma função clara e conversa com as outras por conexões controladas.',
  ),
  block(
    'dentro-pecas',
    'dentro',
    'As peças principais',
    'Os aplicativos são o Desktop, o celular, a CLI, a extensão do Chrome e os canais ligados a serviços de mensagens. O servidor cuida de contas, equipes, Conversas, mensagens, credenciais, integrações e arquivos. Os runtimes mantêm um agente de código vivo e ligado ao provedor de IA escolhido.',
  ),
  block(
    'rodar-lead',
    'rodar',
    undefined,
    'Rodar a Mexerica Power do seu computador serve para conhecer o produto e testar integrações. Para uma equipe de verdade, o servidor pode ficar em Docker Compose ou num cluster Kubernetes.',
  ),
  block(
    'cuidar-lead',
    'cuidar',
    undefined,
    'Manter a operação saudável é acompanhar backups, ver se está tudo bem e saber o que fazer quando algo falha. O backup guarda uma cópia cifrada do banco, dos arquivos, dos Agentes e do Cofre.',
  ),
  block(
    'mudar-lead',
    'mudar',
    undefined,
    'Quem vai alterar o código encontra no repositório as regras de camada, os testes e as verificações que cada mudança precisa passar. As decisões ficam registradas no próprio projeto.',
  ),
]
