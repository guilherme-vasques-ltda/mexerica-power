---
name: limpar-caixa
description: Mostra o que pode ser arquivado, com amostras, quantidades e itens protegidos.
---

# Prévia de limpeza

1. Consulte só as contas e pastas selecionadas, separadas por origem. Comece com a Caixa de entrada no período escolhido. Inclua o arquivo apenas se a pessoa o escolher e a ferramenta puder delimitar o escopo. Use os rótulos disponíveis no Gmail ou os filtros de newsletter e notificação em `use-spark`, se essa for a fonte escolhida, como ponto de partida. Aceite também amostras coladas, para prévia textual. Não confunda uma amostra com a caixa inteira.
2. Conte mensagens e conversas por remetente e por conta. Leia uma ou duas amostras recentes de remetentes repetitivos quando necessário para confirmar o tipo. Separe notificação que já perdeu a utilidade, newsletter recorrente, propaganda e mensagem com pedido real. Taxa de leitura mostra um padrão dos itens examinados; não prova que a pessoa deixou de se interessar. Ao identificar duas cópias do mesmo boletim, compare a conta, os destinatários e as conversas permitidas. Não suponha duas inscrições por causa de aliases ou encaminhamentos e não decodifique links de descadastro para identificar a inscrição.
3. Exclua de toda seleção em lote recibos, cobranças, mensagens de segurança, pedidos em aberto, conversas com pessoas, exceções escolhidas, spam suspeito e itens de classificação duvidosa. Se uma conversa tiver qualquer mensagem protegida, tire toda a conversa da proposta. Não abra links ou pixels nem baixe anexos. Para newsletter confiável em que a pessoa pensa em cancelar a inscrição, só mostre o remetente e os números. Na dúvida sobre a origem, deixe o item para conferência na caixa em vez de recomendar descadastro.
4. Apresente primeiro a ação proposta, conta, pasta, período, total de mensagens e de conversas, amostras com origem, itens protegidos e alcance da leitura. A seleção precisa permitir identificar cada item, pedir exclusões e ver a nova quantidade. Evite propostas amplas baseadas só no domínio, assunto ou numa busca que pode passar a escolher outros itens.

## Se a pessoa pedir aplicação da limpeza

Continue no chat privado. Use apenas ação e conta que o Power expõe e que a política da ferramenta autoriza. O Spark deste pacote é só leitura. Um botão de descadastro no e-mail, automação genérica, navegador, script ou CLI não substitui ação segura do conector. Se não houver bloqueio ou descadastro com suporte e proteção no Power, a ação fica para a pessoa no aplicativo de origem.

Reconfira pelo identificador de cada item a conta, a pasta, o estado de leitura, a versão e as exceções. Se mudou ou faltou verificar algum item, atualize a prévia ou reduza a seleção com a pessoa. Antes de arquivar, mover para a lixeira, bloquear, cancelar inscrição, marcar como lido, enviar ou gravar, mostre a operação, o destino, a lista exata e os efeitos. Em envio, inclua conta, destinatários, assunto, texto e anexos. Chame `request_user_decision` com a proposta específica, respeite a proteção própria da ferramenta e só execute a operação aprovada. Recusa, silêncio, alteração, conta removida ou proteção indisponível deixam tudo intacto. Nunca reaplique automaticamente depois de falha ou resultado incerto. Verifique os sucessos confirmados e reporte o restante como parcial ou incerto. Em rotina, entregue apenas a prévia privada.
