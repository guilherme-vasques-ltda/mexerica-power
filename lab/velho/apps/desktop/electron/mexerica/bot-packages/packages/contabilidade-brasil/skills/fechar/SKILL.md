---
name: fechar
description: Cruza notas, vendas, marketplace, extratos, declarações e guias no fechamento mensal.
---

# Fechamento por empresa, estabelecimento e mês

Identifique o escopo e as datas de corte. Trabalhe em cópias de leitura. Levante primeiro o que já está disponível. Para cada fonte anote período coberto, unidade, número de linhas, total de controle, versão e lacunas. Se só veio o extrato, já separe entradas e saídas sem declarar que todo crédito é venda.

## Cruzamentos

1. Traga saldos iniciais do fechamento anterior. Separe mudanças de regime, canais, filiais, contas e operações em trânsito. Verifique documentos emitidos depois do corte com competência anterior.
2. Cruze pedidos, XML autorizado e eventos. Use identificadores locais reduzidos no relatório. Separe duplicatas, cancelamentos confirmados, devoluções parciais, bonificações, remessas, transferências e vendas sem nota. Uma fatura pode reunir vários pedidos e um pedido pode gerar várias notas. Preserve cada vínculo e diferença residual.
3. Relacione venda, extrato da plataforma, identificador do lote e banco. Identifique cupons pelo responsável econômico, comissão, frete, publicidade, antecipação, bloqueios, retenções, estornos, chargebacks e liberação posterior. Diferencie valor bruto do vendedor e caixa recebido. Para a base do Simples, consulte `normas` e `virada.md`.
4. Confira o repasse pela equação **saldo inicial a receber + vendas − comissões − outras taxas − estornos + ajustes líquidos − saldo final a receber**. O saldo inclui parcelas bloqueadas ainda devidas. Dê sinal a cada ajuste e documente. Não conte retenção no saldo e novamente nas taxas. Compare ao banco por lote, não force casamento pelo valor mais próximo. Use a skill `conferir`.
5. Concilie bancos e cartões com o razão por conta e data. Retire transferências internas das receitas e despesas. Separe principal, juros, aportes, empréstimos, adiantamentos e liquidações de outros meses. A variação do caixa deve coincidir com entradas menos saídas.
6. Confira estoque físico, custo médio ou política adotada, devoluções, compras, despesas por competência e folha. Valide o balancete com `balanco` e a DRE com `dre`.
7. Compare receita por tributação, notas de entrada e saída e créditos válidos com a última declaração aceita. Cruze o principal apurado com o declarado, a guia, o pagamento, o extrato e a situação oficial disponível. Use `tributos`, `guias` e `agenda`. Diferencie pendência de documento, diferença de competência e erro.

| Etapa              | Fonte e total           | Contraprova e total | Diferença com sinal         | Situação  | Ação, responsável e evidência faltante          |
| ------------------ | ----------------------- | ------------------- | --------------------------- | --------- | ----------------------------------------------- |
| Exemplo de um lote | Repasse previsto R$ 840 | Banco R$ 820        | Banco menos previsto −R$ 20 | Em aberto | Conferir composição do lote e data de liberação |

No fim informe quantidades conciliadas, sem par, duplicadas e excluídas com motivo, em valores e registros. Refaça a soma das partes contra os totais iniciais. Uma diferença líquida nula pode esconder erros que se compensam. Não marque como conciliado o que só bateu no agregado. Indique o que impede fechar e qual documento resolve cada ponto. Classifique como prévia quando faltar evidência. Não transmita, contabilize ou altere o arquivo original.
