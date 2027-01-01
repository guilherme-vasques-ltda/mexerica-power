# Prévia de cobrança do Desktop

Esta área existe somente na fixture de teste. Não há entrada em Configurações, leitura de cobrança nem chamada externa no app publicado.

Os componentes recebem leitura, cotações, saldos e ações por propriedades. A tela nunca calcula um valor: mostra a cotação recebida e desabilita a confirmação enquanto ela não chega. Formate valores e datas pelo idioma atual.

Use os nomes do módulo `mexerica/plans`: plano `cloud` ou `cloud_ai`, público `personal` ou `business`, período `month` ou `year`, `paidSeats`, `monthlyCreditsPerSeat` e saldos `monthly` e `purchased`. Na tela, diga **pessoas**, não “assentos”.

Compra de plano, pessoa ou pacote e ajuste de recarga automática só aparecem para administradores. Membros recebem uma frase dizendo quem pode agir. A recarga começa desligada e só pode ligar com limite mensal definido.

A prévia cobre os estados de carregamento, cobrança ativa, pagamento pendente, suspensão e encerramento; créditos normais, baixos, muito baixos e vazios; e a confirmação de mais uma pessoa quando não há espaço livre. Sem créditos, explique que conversas e arquivos continuam disponíveis e ofereça comprar créditos, usar a própria IA ou esperar a renovação.

Use controles existentes, foco de teclado visível, rótulos acessíveis, superfícies e tokens do tema. A fixture deve funcionar no claro, escuro, Clássico, RTL e em 360 px sem rolagem horizontal. Todos os nomes e valores exibidos nela são inventados.

Nos planos, mantenha os nomes **Cloud** e **Cloud with AI** iguais em todos os idiomas. Use uma tradução contextual para o público empresarial. Mostre a periodicidade junto ao total, use **Ends on** para um plano em encerramento, mostre o prazo de retenção em data e hora locais para um plano suspenso e coloque o preço de cada pacote de créditos antes da ação.
