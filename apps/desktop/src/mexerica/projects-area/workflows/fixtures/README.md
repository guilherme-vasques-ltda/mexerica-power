# Ensaio da correção de um cabeçalho repetido

As duas planilhas são fictícias. Use cópias.

| Entrada                   | Resultado esperado                                               |
| ------------------------- | ---------------------------------------------------------------- |
| sales.csv                 | Mesmos bytes. Nenhuma linha removida.                            |
| sales-repeated-header.csv | Só a linha 2 removida. A saída tem os mesmos bytes de sales.csv. |

A segunda linha precisa ser idêntica ao cabeçalho inteiro. Nenhum dado válido deve mudar. Uma diferença de coluna ou cabeçalho incerto exige interromper o ensaio. Nos dois casos, compare os originais antes e depois para comprovar que ficaram iguais.

O editor atual guarda uma orientação em texto e uma cópia desligada. A comparação de instruções não executa as planilhas. Os resultados acima são o aceite de uma execução isolada futura com a operação ligada ao fluxo, sem ferramentas de escrita no projeto nem envio externo.
