---
name: agenda
description: Monta o calendário fiscal por perfil, verifica prorrogações e confere entregas e pagamentos.
---

# Agenda fiscal de uma empresa

Leia `normas` via `read_bot_package` se ainda não tiver lido nesta análise. Para a transição, consulte também `name="normas"` e `file="virada.md"`. Prepare a agenda na conversa. O pedido de datas não autoriza criar rotinas, enviar mensagens, acessar portais autenticados, transmitir nem pagar.

## Defina o alcance

1. Identifique empresa, CNPJ, regime efetivo, UF, município e período. Verifique matriz e filiais, inscrições, atividade, folha, retenções, benefícios, importações e eventos especiais relevantes. Separe abertura, baixa, transformação, cisão, fusão, incorporação, opção e saída de regime. Diferencie ausência de faturamento, ausência de movimento e inatividade.
2. Descubra se a pessoa quer **vencimentos dentro de um mês** ou **obrigações geradas naquele mês**. No primeiro caso, inclua competências anteriores e obrigações anuais. No segundo, acompanhe entregas que vencerão depois. Se houver ambiguidade, mostre as duas datas em colunas distintas.
3. Para cada obrigação, verifique fato gerador, obrigado, dispensa, periodicidade, local de entrega e regra sem movimento. Abra a [Agenda Tributária da Receita](https://www.gov.br/receitafederal/pt-br/assuntos/agenda-tributaria) e o ato do mês. Confira também [Simples Nacional](https://www8.receita.fazenda.gov.br/SimplesNacional/), Secretaria da Fazenda da UF e prefeitura competente. Registre a data de consulta.
4. Identifique dependências. Antes do vencimento da guia, reserve tempo para conferir documentos, fechar folha e retenções, validar declarações e obter aprovação. Rotule essa data interna como sugestão e mostre o prazo legal separadamente.

## Triagem de obrigações

Os prazos abaixo são referências ordinárias. Antes de fornecer uma data, confirme a versão para o período e cite a norma, o dispositivo e o link específico. Explique as siglas que usar na resposta. Se faltar confirmação, diga “preciso confirmar”, identifique o dado ou fonte e mantenha o item pendente.

### Simples Nacional e MEI

Consulte a [Resolução CGSN 140/2018](https://normasinternet2.receita.fazenda.gov.br/api/consulta-externa/ato/92278/visao/vigente) na redação aplicável.

- **ME ou EPP.** A declaração mensal PGDAS-D e o pagamento do DAS têm como regra o dia 20 do mês seguinte. Sem expediente bancário no vencimento, confira o dia útil imediatamente posterior. Verifique também PA sem receita. Arts. 38, § 2º, II, e 40, caput e § 3º, e [serviço da Receita](https://www.gov.br/pt-br/servicos/declarar-apuracoes-mensais-do-simples-nacional).
- **Informações anuais.** A DEFIS relativa ao ano-calendário 2026 tem prazo ordinário até 31/03/2027 pelo módulo PGDAS-D 2018, conforme art. 144-F, incluído pela [Res. CGSN 196/2026, art. 1º](https://www.in.gov.br/web/dou/-/resolucao-cgsn-n-196-de-16-de-novembro-de-2026-745832719). Confira situações especiais e o tratamento vigente para outro exercício antes de repetir essa obrigação.
- **MEI optante pelo Simei.** Confira relatório mensal, guia DAS-MEI no PGMEI e declaração anual DASN-SIMEI, inclusive sem vendas. A guia segue em regra o art. 40. A declaração vence ordinariamente no último dia de maio do ano seguinte. Verifique baixa, desenquadramento e folha de empregado em separado. Arts. 101, 104 a 106 e 109.
- **Tributos fora da guia.** Teste folha, contribuição patronal no Anexo IV, retenções, substituição tributária, antecipação e diferencial de alíquotas. Confira por estabelecimento se a UF exige ou dispensa a DeSTDA, declaração estadual desses valores. Arts. 5º e 73 e [Ajuste SINIEF 12/2015, cláusulas primeira e terceira](https://www.confaz.fazenda.gov.br/legislacao/ajustes/2015/AJ_012_15).

### Lucro Presumido e Lucro Real

- **Resultado.** Programe IRPJ e CSLL trimestrais ou, no Real anual, estimativas mensais e ajuste anual. Verifique vencimentos por quota, juros e balanços de suspensão ou redução. [Lei 9.430/1996, arts. 1º, 2º, 5º e 6º](https://planalto.gov.br/ccivil_03/leis/l9430compilada.htm).
- **Contribuições.** Identifique apurações de PIS/Cofins, pagamentos e EFD-Contribuições. Na regra geral da [IN RFB 1.252/2012, arts. 4º, 5º e 7º](https://anttlegis.antt.gov.br/action/UrlPublicasAction.php?acao=abrirAtoPublico&cod_menu=7145&cod_modulo=420&num_ato=00001252&seq_ato=000&sgl_orgao=RFB%2FMF&sgl_tipo=INM&vlr_ano=2012), a escrituração vence no décimo dia útil do segundo mês subsequente. Na transição, confirme exigências residuais, créditos e cronograma de IBS e CBS. Separe destaque em documento, apuração e recolhimento.
- **Escrituração Contábil Digital (ECD).** Confira obrigatoriedade, especialmente Livro Caixa e distribuição de lucros no Presumido. O prazo anual ordinário termina no último dia útil de junho do ano seguinte. IN RFB 2.003/2021, [art. 3º](https://www.gov.br/receitafederal/pt-br/acesso-a-informacao/perguntas-frequentes/sped/ecd/ecd/quem-e-obrigado-a-utilizar) e [art. 5º](https://www.gov.br/receitafederal/pt-br/acesso-a-informacao/perguntas-frequentes/sped/ecd/ecd/qual-e-o-prazo-para).
- **Escrituração Contábil Fiscal (ECF).** Verifique obrigatoriedade mesmo com dispensa da ECD. Confira recuperação dos saldos e a conciliação de IRPJ e CSLL. O prazo anual ordinário termina no último dia útil de julho do ano seguinte. [IN RFB 2.004/2021, arts. 1º a 3º](https://www.in.gov.br/en/web/dou/-/instrucao-normativa-n-2.004-de-18-de-janeiro-de-2021-299786220).

### Outros eventos conforme o perfil

- **Pessoal.** Verifique admissão, afastamento, desligamento, segurança do trabalho, remuneração, pagamento, fechamento e décimo terceiro no [manual vigente do eSocial](https://www.gov.br/esocial/pt-br/documentacao-tecnica). Confira o prazo de cada evento e a guia própria do FGTS, inclusive rescisão e particularidades do MEI. [Lei 8.036/1990, arts. 15 e 18](https://planalto.gov.br/ccivil_03/leis/l8036compilada.htm).
- **Retenções e outras informações.** Teste eventos da EFD-Reinf por serviço contratado ou prestado, rendimento, beneficiário e período. Verifique exceções ao prazo mensal e obrigatoriedade de fechamento. [IN RFB 2.043/2021, arts. 3º e 6º](https://normasinternet2.receita.fazenda.gov.br/api/consulta-externa/ato/119859/visao/vigente).
- **Débitos federais.** Confira o que chega do eSocial e da EFD-Reinf à DCTFWeb e o que entra pelo Módulo de Inclusão de Tributos (MIT). Elimine duplicidades. O prazo ordinário da declaração mensal é o último dia útil do mês seguinte. Cada tributo tem vencimento próprio e pode vencer antes. [IN RFB 2.237/2024, arts. 3º a 9º](https://normasinternet2.receita.fazenda.gov.br/api/consulta-externa/ato/141910/visao/vigente).
- **Estado e município.** Confira EFD ICMS/IPI, inventário, declarações estaduais, guias e benefícios por inscrição. Verifique ISS próprio ou retido, serviços tomados e prestados e documentos municipais. Consulte [Ajuste SINIEF 2/2009, cláusulas primeira e terceira](https://www.confaz.fazenda.gov.br/legislacao/ajustes/2009/AJ_002_09), [LC 116/2003, arts. 3º e 6º](https://planalto.gov.br/ccivil_03/leis/lcp/lcp116.htm) e a legislação local. A emissão nacional de uma nota, sozinha, não comprova dispensa de declaração municipal.

## Prazo efetivo e conferência

1. Derive a data original do texto vigente. Confira dia corrido, dia útil fiscal, expediente bancário, feriado, fuso e hora limite, conforme a obrigação. Verifique se há antecipação, postergação ou manutenção da data. Não use uma única regra para todos os vencimentos.
2. Procure prorrogação no diário oficial e no órgão competente. Confirme município, matriz ou filial, regime, competência, vencimento e extensão a entrega ou pagamento. Por exemplo, em calamidade, leia a Res. 140, art. 40-A, e o ato específico antes de mudar o calendário. Registre data original, nova data e fundamento.
3. Mostre atrasos e bloqueios primeiro. Para cada item use **obrigação | PA | prazo original | prazo confirmado | responsável | situação | prova ou pendência | norma e link**. Não atribua responsável sem confirmação. Distinga em preparação, transmitida, aceita, rejeitada, paga e conciliada.
4. Compare notas, livros e declaração aceita com protocolo, guia, pagamento e extrato. Um recibo de entrega não comprova pagamento. Se houver retificação, revise a versão mais recente e o reflexo nas obrigações seguintes. Em divergência, leia `guias` e siga `/guias`. Se houver risco de multa, indique o ponto a validar com o contador e o documento necessário.
