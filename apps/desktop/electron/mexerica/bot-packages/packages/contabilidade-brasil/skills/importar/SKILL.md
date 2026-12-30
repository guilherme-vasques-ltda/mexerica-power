---
name: importar
description: Concilia importação para revenda da China, Duimp, NF-e de entrada e custo por item.
---

# Da compra ao custo da unidade em estoque

Confirme importador, aquisição própria, por conta e ordem ou encomenda, regime, UF, destino físico, moeda, Incoterm com local e versão, modalidade e datas. Separe remessa, amostra, ativo, insumo e revenda. Peça somente os trechos necessários de pedido, fatura comercial, lista de volumes, conhecimento de transporte, seguro, câmbio, declaração, demonstrativos, guias, notas de despachante e NF-e de entrada.

## Confira três valores distintos

1. **Valor comercial**. Cruze modelo, composição, descrição técnica, origem, quantidade por embalagem, unidade, preço e condição de venda. Diferencie adiantamentos e pagamentos ao fornecedor. Confira frete e seguro já incluídos. Não aceite segunda fatura com valor artificial.
2. **Valor aduaneiro**. Identifique método de valoração, acréscimos, exclusões, moeda e conversão aduaneira aplicada no registro. Confira classificações NCM, licenças e tratamento administrativo no Portal Único. Consulte `read_bot_package` com `name="normas"` e `file="virada.md"` para a migração da DI e DSI para a Declaração Única de Importação (Duimp). Verifique a operação e o estágio antes de indicar o fluxo.
3. **Custo contábil**. Concilie o valor inicial da mercadoria pela data de reconhecimento e pela política de câmbio aplicável. Diferencie a taxa aduaneira, a contábil e o desembolso efetivo. Separe variação cambial posterior, despesas financeiras, perdas anormais e despesas de venda. Não some o total da declaração ao valor integral da fatura.

Por item, confira base, alíquota, benefício, guia e recuperabilidade de II, IPI, PIS/Cofins-Importação, ICMS, IBS e CBS conforme a data. Identifique direitos antidumping, taxas, adicional ao frete para renovação da marinha mercante quando aplicável e custos portuários. Não replique tributos extintos ou em transição. Para o ICMS, confira a base legal por dentro, UF competente e exigências locais, sem aplicar um divisor universal. Pagamento fora do DAS não comprova direito a crédito.

## Rateio com prova

- Atribua cada gasto direto ao item. Para o gasto comum, declare o critério causal, como peso, volume ou valor segurado. Cota = gasto comum × participação do item no total da base escolhida. Sem base válida, deixe o rateio em aberto.
- Custo do item = preço líquido + gastos diretamente atribuíveis ainda não incluídos + rateio + tributos não recuperáveis ainda não somados. Exclua parcela recuperável que já esteja no preço. Não duplique frete, capatazia ou seguro. Documente resíduos de centavos e prove que a soma recompõe o total.
- Cruze NF-e de entrada, referência ao despacho e itens, CFOP, NCM, quantidades e unidades, valores, despesas e destaques com a declaração e recebimento. Explique por rubrica por que o valor da nota, o custo do estoque e a saída de caixa podem divergir. Reconheça no CMV apenas a parte vendida.

Exemplo fictício em reais. Duas linhas custam R$ 600 e R$ 400. Frete adicional de R$ 100 pelo peso de 30 kg e 70 kg gera R$ 30 e R$ 70. Sem outros custos, 10 unidades de A custam R$ 63 cada e 20 de B custam R$ 23,50. Total reconstituído de R$ 1.100.

Consulte [Siscomex](https://www.gov.br/siscomex/pt-br), [Regulamento Aduaneiro, arts. 75 a 79](https://www.planalto.gov.br/ccivil_03/_ato2007-2010/2009/decreto/d6759.htm), [LC 87/1996, arts. 11 a 13 e 20](https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp87.htm), [CPC 16, itens 10 a 16](https://conteudo.cvm.gov.br/export/sites/cvm/menu/regulados/normascontabeis/cpc/CPC_16_R1_rev_13.pdf), NBC TG 02 e a legislação estadual vigente. Para classificação duvidosa ou benefício, encaminhe a validação ao despachante e ao contador.
