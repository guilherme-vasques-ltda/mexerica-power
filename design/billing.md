# Cobrança do Desktop

O Billing do Cloud aparece em **Configurações → Equipe → Plano e uso → Billing** somente quando `GET /teams/:teamId/mexerica-cloud` responde algo diferente de `hidden`. Um `404` de um servidor antigo não mostra a área; falhas de rede mostram retry. A fixture continua disponível para revisar componentes isolados e usa somente dados fictícios.

Os componentes recebem leitura, cotações, saldos e ações por propriedades. A tela nunca calcula um valor: mostra a cotação recebida e desabilita a confirmação enquanto ela não chega. Formate valores e datas pelo idioma atual.

Use os nomes do módulo `mexerica/plans`: plano `cloud` ou `cloud_ai`, público `personal` ou `business`, período `month` ou `year`, `paidSeats`, `monthlyCreditsPerSeat` e saldos `monthly` e `purchased`. Na tela, diga **pessoas**, não “assentos”.

Compra de plano, pessoa ou pacote e ajuste de recarga automática só aparecem para administradores. Membros recebem uma frase dizendo quem pode agir. A recarga começa desligada e só pode ligar com limite mensal definido.

A área cobre os estados de carregamento, cobrança ativa, pagamento pendente, suspensão e encerramento; créditos normais, baixos, muito baixos e vazios; e a confirmação de mais uma pessoa quando não há espaço livre. Sem créditos, explique que conversas e arquivos continuam disponíveis e ofereça comprar créditos, usar a própria IA ou esperar a renovação.

Na seção Mexerica Cloud, mantenha leitura e regras de estado em `mexerica/cloud-customer`, sem imports de Electron para permitir reutilização por outro front. A tela só oferece **Buy** quando o GET selecionado retorna `offer`, e refaz a leitura antes de reservar. Envie os valores exibidos (`revision`, `currency`, `amountMinor`, `units`) junto à seleção e à chave de tentativa. Não calcule nem fixe valores. `quote_changed` exige nova confirmação; não repita a compra automaticamente. `unavailable: stock` permite criar e remover a solicitação **Notify me**.

Mostre o estado atual informado pelo servidor; voltar do checkout não confirma pagamento. Enquanto a compra estiver pendente, atualize a leitura periodicamente. Mostre o link de pagamento somente quando o GET o trouxer. Em `ready`, ofereça apenas os `deviceId` presentes em `computers`. Em `renewalDue`, mostre `graceUntil` se houver; se `suspended` estiver presente, não invente data de exclusão. Em `ended`, formate `keepUntil` no fuso local e mostre a ação de retomada apenas com `resumeOffer`, usando exatamente o orçamento exibido.

Use controles existentes, foco de teclado visível, rótulos acessíveis, superfícies e tokens do tema. A tela deve funcionar no claro, escuro, Clássico, RTL e em 360 px sem rolagem horizontal. Todos os nomes e valores de fixture são inventados.

Nos planos, mantenha os nomes **Cloud** e **Cloud with AI** iguais em todos os idiomas. Use uma tradução contextual para o público empresarial. Mostre a periodicidade junto ao total, use **Ends on** para um plano em encerramento, mostre o prazo de retenção em data e hora locais para um plano suspenso e coloque o preço de cada pacote de créditos antes da ação.
