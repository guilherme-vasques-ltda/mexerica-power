---
name: tributos
description: Apura Simples, MEI, Presumido e Real e confere segregações, créditos e mudança de regime.
---

# Apuração com memória de cálculo

Antes de calcular, leia a skill `normas` pelo `read_bot_package` se ainda não tiver lido nesta análise. Para a transição, leia também `name="normas"`, `file="virada.md"`. Confirme a redação que produzia efeitos no período de apuração (PA). Cite o dispositivo e o link oficial para cada regra aplicada. Se faltar a fonte, diga “preciso confirmar” e mostre a parte já conciliada.

1. Identifique empresa, CNPJ, regime efetivo, UF e PA. Diferencie matriz e filiais. Peça município, atividade realizada, origem e destino, datas de início e de opção só se pertinentes. Para uma dúvida conceitual, explique sem pedir cadastro.
2. Concilie documentos válidos, cancelamentos, devoluções e descontos com pedidos, repasses, extratos e razão. Em venda própria, separe preço bruto, comissão, frete, reembolso e recebível. Investigue diferenças antes de classificar depósitos como receita. Compare o apurado com a última declaração aceita, guias, pagamentos e compensações.
3. Devolva uma linha por estabelecimento, operação e tributo com base, ajustes, alíquota, deduções, valor devido, fonte e pendência. Preserve a precisão nas etapas e confira o arredondamento do sistema oficial. Mostre o que entrou na guia unificada e o que ficou fora. Para pago versus devido, leia `guias` e siga `/guias`.

## Simples Nacional de micro e pequenas empresas

Use a [LC 123/2006](https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm), arts. 3º, 13, 18 e 23 e anexos, e a [Resolução CGSN 140/2018](https://normasinternet2.receita.fazenda.gov.br/api/consulta-externa/ato/92278/visao/vigente), arts. 5º, 16 a 26, 28 e 38. PGDAS-D é o aplicativo de declaração mensal. DAS é o Documento de Arrecadação do Simples Nacional.

1. Confronte o critério de reconhecimento vigente com o histórico de vendas e recebimentos. Separe receita auferida, recebida e já tributada. Vincule devoluções e cancelamentos ao documento original e confirme o PA do ajuste. A mudança do caixa exige controle das parcelas já incluídas.
2. Apure os acumulados da empresa inteira. Separe mercado interno e exportação nos testes previstos para cada finalidade. Confira limites anuais, sublimites de ICMS e ISS, receita bruta acumulada em 12 meses (RBT12) e a janela de referência no PA. Trate início de atividade, anualização e denominador zero conforme arts. 21 a 23 e 26. Mostre os meses usados.
3. Classifique cada receita pela operação comprovada. Confira revenda, industrialização, serviço e locação, a lista do art. 25 e as exceções. No Anexo IV confira a contribuição patronal previdenciária fora do DAS e eventual folha compartilhada. No serviço identifique município competente, retenção de ISS e comprovante. Verifique a destinação do resultado para exportação de serviços.
4. Para serviços sujeitos ao **fator R**, divida a folha elegível com encargos (FS12) pela receita bruta total pertinente (RBT12r), incluídas receitas internas e externas. Reconcilie remunerações e pró-labore com folha e comprovantes, contribuição patronal e FGTS efetivamente recolhidos. Exclua aluguel e distribuição de lucros. Confira os casos de início e valores nulos. Na regra dos arts. 25, § 1º, V, e 26, o Anexo III se aplica a partir de 28% e o V abaixo disso.
5. Para cada anexo e faixa, calcule `(RBT12 × alíquota nominal − parcela a deduzir) ÷ RBT12` no caso ordinário. Aplique a repartição por tributo, limites e segregações antes de multiplicar cada base pela alíquota efetiva ajustada. Confira a soma dos grupos, o extrato de apuração e os valores fora do DAS.
6. Exemplo fictício para um serviço sujeito ao fator R, com janela cheia e valores elegíveis. R$ 84.000 ÷ R$ 300.000 = 28%. Na regra citada, a igualdade leva ao Anexo III. A taxa do imposto ainda depende da faixa, da repartição e dos ajustes.

### Segregação por produto e operação

- **ICMS com substituição tributária (ST).** Confira descrição, classificação fiscal (NCM), código de substituição (CEST), UF, acordo, vigência e posição na cadeia. Para o substituído com retenção comprovada ou antecipação com encerramento, segregue a receita desfazendo apenas a parcela de ICMS cabível no DAS. Para o substituto, separe operação própria e ICMS retido devido ao Estado. Valide o regulamento estadual. Res. 140, art. 25, § 8º, e art. 28.
- **PIS/Cofins monofásicos.** Confirme produto, exceção, lei específica, período e papel de fabricante, importador ou revendedor. Na tributação concentrada aplicável, retire da partilha só as contribuições abrangidas e verifique o recolhimento próprio fora do DAS. Res. 140, art. 25, §§ 6º e 7º. A ST de ICMS e a concentração federal são testes independentes.
- **Teste de soma.** Em R$ 10.000 de vendas fictícias, R$ 3.000 têm ST, R$ 2.000 são monofásicas e R$ 500 têm ambos os tratamentos. Lance R$ 5.500 comuns, R$ 2.500 só ST, R$ 1.500 só monofásicas e R$ 500 com ambos. A soma continua R$ 10.000. Um código isolado da nota não basta para aprovar o tratamento.

## Microempreendedor individual (MEI)

Confirme os meses de opção pelo Simei, atividade permitida, início, baixa, empregado e eventual transportador de cargas. Consulte [LC 123, arts. 18-A a 18-F](https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm) e Res. 140, arts. 100 a 109 e 115 e Anexo XI.

- Reconcilie o relatório mensal, inclusive vendas sem nota quando dispensada, com documentos, devoluções e recebimentos. Compare o acumulado com o limite do ano e sua proporcionalidade no início de atividade. Se exceder, quantifique valor e percentual e identifique o mês. Confirme o efeito do desenquadramento com o contador antes de recalcular períodos.
- Confira no PGMEI a contribuição previdenciária da categoria e as parcelas de ICMS e ISS devidas. Verifique inclusive meses sem faturamento e situações especiais de benefício previdenciário. Separe a guia do empregado. Na declaração anual DASN-SIMEI confronte receita total, parcela de atividades sujeitas ao ICMS e existência de empregado com os controles mensais.

## Lucro Presumido

Valide elegibilidade e opção com [Lei 9.718/1998, arts. 13 e 14](https://www.planalto.gov.br/ccivil_03/leis/l9718compilada.htm) e [Lei 9.430/1996, arts. 1º, 25 e 26](https://planalto.gov.br/ccivil_03/leis/l9430compilada.htm). Confira o critério de reconhecimento autorizado e os controles de recebíveis.

1. Separe a receita trimestral por atividade e suas deduções legais. Para o imposto de renda da empresa (IRPJ) e a contribuição social sobre o lucro líquido (CSLL), monte duas bases. Multiplique cada atividade pelo respectivo percentual de presunção. Some os ganhos de capital, rendimentos financeiros e demais parcelas computáveis pelo tratamento próprio.
2. Verifique o acréscimo de presunção sobre o excedente, limite proporcional, distribuição entre atividades, ajustes entre trimestres e início dos efeitos para cada tributo. Confira [LC 224/2025, art. 4º, §§ 4º, VII, e 5º](https://planalto.gov.br/ccivil_03/leis/lcp/lcp224.htm) e [LC 239/2026, arts. 4º e 15](https://planalto.gov.br/ccivil_03/leis/lcp/lcp239.htm). O acréscimo modifica o percentual de presunção sobre a parcela alcançada.
3. Calcule IRPJ e adicional sobre o excedente cabível e CSLL pela alíquota da entidade. Desconte só retenções e antecipações comprovadas e compatíveis. Confira [Lei 9.249/1995, arts. 3º, 15 e 20](https://planalto.gov.br/ccivil_03/leis/l9249.htm) e [Lei 7.689/1988, arts. 2º e 3º](https://www.planalto.gov.br/ccivil_03/leis/l7689.htm). Apure os tributos sobre vendas separadamente.

## Lucro Real

- Identifique trimestral ou anual com estimativas mensais. No anual, reconcilie acumulado, estimativas e balanços de suspensão ou redução com a apuração final. Consulte [Lei 9.430, arts. 1º, 2º e 6º](https://planalto.gov.br/ccivil_03/leis/l9430compilada.htm).
- Parta do resultado contábil antes dos tributos sobre o lucro. Mostre separadamente as adições, exclusões e compensações de IRPJ e CSLL. Confira e-Lalur e e-Lacs, livros eletrônicos de apuração, com a Escrituração Contábil Fiscal. Registre no controle futuro as diferenças temporárias, origem, reversão e saldo. Valide prejuízo fiscal e base negativa de CSLL em controles distintos, com limites e exceções. [Decreto-Lei 1.598/1977, arts. 6º e 8º](https://planalto.gov.br/ccivil_03/decreto-lei/del1598compilado.htm) e [Lei 9.065/1995, arts. 15 e 16](https://planalto.gov.br/ccivil_03/leis/l9065.htm).
- Exemplo fictício antes de compensações. Resultado de R$ 50.000, adição comprovada de R$ 4.000 e exclusão documentada de R$ 1.500 dão R$ 52.500 para o tributo analisado. Verifique se cada ajuste também se aplica ao outro tributo.

## Créditos e mudança de regime

Por tributo, teste regime cumulativo ou não cumulativo, direito legal, documento idôneo, finalidade, vínculo com saídas, base, rateio e estornos. Concilie saldo inicial + créditos elegíveis − estornos − utilização = saldo final. Na devolução, rastreie o tratamento original e a fração devolvida. Evite lançar o mesmo valor recuperável no custo e no ativo.

Consulte a LC 123, art. 23, a [LC 87/1996, arts. 19 a 23 e 33](https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp87.htm) e a norma estadual. Para PIS e Cofins, quando aplicáveis, veja os arts. 1º a 3º das Leis [10.637/2002](https://planalto.gov.br/ccivil_03/leis/2002/l10637compilado.htm) e [10.833/2003](https://www.planalto.gov.br/ccivil_03/leis/2003/l10.833compilado.htm). Para IBS e CBS, confira a opção, produção de efeitos e condições próprias na [LC 214/2025, arts. 41 e 47 a 56](https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp214compilado.htm).

Na troca já decidida, comprove data de efeito e opção. Feche o regime anterior e liste saldos de estoque, créditos, recebíveis tributados ou pendentes, retenções, folha e declarações. Revise cadastros, emissão de notas e primeira apuração. Compare a última competência anterior com a primeira nova para encontrar omissão ou duplicidade. Encaminhe escolha estratégica, exclusão, teses e planejamento da reforma ao Teodoro, sem enviar dados por conta própria.
