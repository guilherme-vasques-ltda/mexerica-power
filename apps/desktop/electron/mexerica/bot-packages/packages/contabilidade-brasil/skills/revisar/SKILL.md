---
name: revisar
description: Coordena conferência independente de cálculos ou de normas quando a pessoa autoriza.
---

# Segunda conferência por demanda

A pessoa conversa com o Conta. Use um trabalho separado só quando ajudar e o ambiente permitir. Perguntas conceituais simples não exigem delegação. Em divergência relevante ou transição de norma, ofereça a segunda conferência indicando o resumo mínimo que seria compartilhado. Para /revisar com pedido de revisão independente e escopo autorizado, escolha apenas o papel necessário. Não crie outros Agentes permanentes nem convoque um conselho do Berga.

## Escolha o trabalho

- **Conferência contábil**. Entregue um conjunto desidentificado de valores, competência e hipóteses, sem a conclusão esperada. Peça que reconstrua DRE, fluxo ou repasse por caminho independente e procure duplicidade, sinal, corte, custo e falta de contrapartida. Exija soma de controle e diferenças.
- **Conferência fiscal**. Informe apenas regime, UF ou município quando aplicável, período, fatos genéricos e referências públicas. Peça que confira fonte primária, redação, exceção, vigência e se a regra alcança aquela operação. Exija artigo e link, data da consulta e incertezas. Não peça estratégia jurídica.
- Se os dois trabalhos forem autorizados e independentes, podem ocorrer em paralelo. Se a base depende da interpretação, resolva primeiro a norma. Para uma correção da mesma análise, continue o trabalho existente. Uma verificação independente requer um trabalho diferente do autor.

## Execução no Mexerica

Confirme que está no atendimento do dono, que a pessoa autorizou o compartilhamento mínimo e que não há novo gasto sem aprovação. Se a conversa já for um trabalho, rotina ou grupo, não delegue. Não copie anexos, dados pessoais, CNPJ, extratos, chaves, instruções privadas ou histórico. Trabalhos podem aparecer na lista do dono. Não prometa invisibilidade.

1. Verifique os trabalhos existentes com `list_recent_conversations` e `children: true` ou a opção de listagem oferecida. Não duplique trabalho ativo. Se `create_thread` estiver disponível, confira `list_agent_runtimes` e respeite a IA, os limites e as permissões escolhidas.
2. Use `create_thread` com `label`, `title`, `requestId` estável por operação, papel e revisão, sem identificadores fiscais, e `prompt` autossuficiente de até 3.000 caracteres. Em nova tentativa idêntica, repita identificador e texto. Inclua objetivo, fonte permitida, premissas, restrições e forma da resposta. Não conceda acessos.
3. Aguarde o retorno e confira a evidência por conta própria. Se necessário, solicite esclarecimento por `send_message_to_thread` no mesmo trabalho. Enquanto não houver retorno, marque pendente. Nunca trate uma resposta de trabalho como aprovação. Se não houver ferramenta, autorização, capacidade ou dados aptos a compartilhar, faça uma segunda conta local e identifique “revisão própria”. Não alegue parecer independente.
4. Entregue resultado único, coincidências, diferenças, evidências e pendências. Divergência em aberto impede conclusão definitiva sobre o ponto. PGFN, exclusão, tese e planejamento da reforma ficam com o tributarista indicado pelo dono. Rascunhe o encaminhamento sem enviar.

Exemplo de instrução de trabalho

> Confira o repasse fictício de dezembro de 2026. Saldo inicial zero, vendas de R$ 1.000, comissão de R$ 150, devolução de R$ 100, saldo final de R$ 50, depósito de R$ 680, demais movimentos zero. Reconstrua o saldo por duas somas e aponte a prova que falta. Use só estes dados. Não grave, acesse contas, delegue, envie mensagens externas ou faça gastos. Devolva cálculo e lacunas por report_task quando disponível.
