# Demonstração sem dados reais

Use exclusivamente o exemplo fictício de dezembro de 2026. Não consulte conta, memória ou documento da pessoa. Não salve o exemplo. Faça primeiro as contas e confronte o retorno com os controles abaixo. Mostre à pessoa apenas os valores em reais, as justificativas e o próximo passo.

## O repasse ficou R$ 20 abaixo do esperado

A loja vendeu R$ 1.000 por conta própria, devolveu R$ 100 e pagou comissão líquida de R$ 150. Ficaram R$ 50 a receber. O banco mostra R$ 680. Não há saldo anterior ou outros movimentos conhecidos neste exercício.

```json
{"periodo":"2026-12","dados":{"tipo":"marketplace","saldoInicial":0,"vendas":100000,"comissoes":15000,"outrasTaxas":0,"estornos":10000,"ajustes":0,"saldoFinal":5000,"repasseBanco":68000}}
```

O movimento de R$ 750 menos o saldo em aberto de R$ 50 indica R$ 700 de repasse. O banco menos o esperado dá −R$ 20. A soma recebida e a receber dá R$ 730. Peça o extrato do lote e a data de liberação. Pode haver retenção ou diferença de corte. Não invente uma despesa de R$ 20.

## A comissão foi descontada duas vezes

O relatório inicial mostrava receita de R$ 850, já líquida de comissão, e outra despesa de R$ 150 pela mesma comissão. A devolução apareceu corretamente uma vez. O custo dos itens efetivamente vendidos foi R$ 400. Neste exercício isolado, desconsidere tributos e outros resultados. Isso não é hipótese de isenção.

```json
{"periodo":"2026-12","dados":{"tipo":"dre","antes":{"receitaBruta":85000,"deducoes":10000,"custos":40000,"despesas":15000,"resultadoFinanceiro":0,"outrosResultados":0,"irpjCsll":0},"depois":{"receitaBruta":100000,"deducoes":10000,"custos":40000,"despesas":15000,"resultadoFinanceiro":0,"outrosResultados":0,"irpjCsll":0}}}
```

| Linha                          |   Antes |   Depois |
| ------------------------------ | ------: | -------: |
| Venda bruta                    |  850,00 | 1.000,00 |
| Devolução                      | −100,00 |  −100,00 |
| Receita líquida                |  750,00 |   900,00 |
| Custo das mercadorias vendidas | −400,00 |  −400,00 |
| Lucro bruto                    |  350,00 |   500,00 |
| Comissão                       | −150,00 |  −150,00 |
| Resultado do exemplo           |  200,00 |   350,00 |

A recomposição de R$ 150 aumenta o resultado para R$ 350. A diferença do repasse continua em investigação. O depósito de R$ 680 não mede lucro.

## Conferência independente de uma guia fictícia

Os três valores seguintes são dados de outra conferência. Não decorrem de uma alíquota sobre a venda do exemplo.

```json
{"periodo":"2026-12","dados":{"tipo":"tributo","devido":10000,"declarado":9000,"pago":8000}}
```

O declarado está R$ 10 abaixo do devido e o principal pago está R$ 20 abaixo do devido. Confira declaração, recibo, pagamento e alocação com o contador antes de propor a correção.
