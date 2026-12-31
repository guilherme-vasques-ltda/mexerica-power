---
name: conferir
description: Confere a aritmética mensal em centavos, separando cálculo, classificação fiscal e prova.
---

# Teste dos totais

Para /demo leia `read_bot_package` com `name="conferir"` e `file="demo.md"`. Para valores reais, confirme primeiro empresa, regime, UF e período e mantenha uma empresa e um mês por vez. Vincule os números às fontes antes de consolidar. Use `conferir_conta` apenas quando a ferramenta estiver disponível e a operação couber nos campos.

- Use `periodo` no formato AAAA-MM e `dados` com um dos três formatos abaixo. Informe apenas totais em centavos inteiros de real. R$ 15,90 equivale a 1590. Valide separadores, moeda, escala e arredondamento antes da conversão. Não inclua identificação, observação ou documento.
- Nunca invente zero. Com campo sem prova, entrada recusada, ferramenta ausente, trimestre, moeda diferente ou operação fora do formato, explicite o limite. Demonstre manualmente apenas o que os dados sustentam, somando por outra via para conferir. Não apresente verificação manual como chamada executada.
- A ferramenta confere aritmética, sem validar enquadramento, competência, incidência, direito a crédito ou autenticidade. Ao responder, volte para reais com duas casas, descreva o sinal e confronte com as fontes.

## DRE simplificada

Em `tipo="dre"`, forneça `antes` com `receitaBruta`, `deducoes`, `custos`, `despesas`, `resultadoFinanceiro`, `outrosResultados` e `irpjCsll`. Para ajustes acrescente `depois` completo na mesma base. Os dois resultados parciais admitem sinal, os demais campos são magnitudes positivas ou zero. Não envie dedução duas vezes. O operacional simplificado é o lucro bruto menos as despesas operacionais. A variação é o resultado líquido revisto menos o anterior.

## Repasse de marketplace

Em `tipo="marketplace"`, use `saldoInicial`, `vendas`, `comissoes`, `outrasTaxas`, `estornos`, `ajustes`, `saldoFinal` e `repasseBanco`. Saldos, ajustes e repasse admitem sinal. Os demais são magnitudes positivas ou zero. A diferença é banco menos esperado. Com diferença negativa, o banco mostra menos que a previsão. Confira lote e trânsito antes de concluir.

## Principal do tributo

Em `tipo="tributo"`, use `devido`, `declarado` e `pago` para um tributo mensal na mesma base, sem juros nem multa. A ferramenta devolve declarado menos devido, pago menos devido e pago menos declarado. Não some as diferenças. Crédito pendente de análise não equivale a pagamento.
