# Da compra na China à devolução no Brasil

Guia de trabalho para o assistente tributário • Pesquisa em 30/12/2026 • Brasil, mercadorias para revenda. Trate datas, tarifas e janelas como observações históricas. Reabra o ato aplicável ao fato gerador antes de responder sobre um caso real. Nenhuma UF, empresa ou NCM foi presumida para o usuário.

**A primeira pergunta é quem comprou a mercadoria no exterior.** Se a própria loja do Simples a importou e agora vende no Brasil, a orientação oficial para essa receita é **Anexo II** na sistemática aqui examinada. Se ela comprou de um distribuidor no Brasil para simples revenda, investigue o **Anexo I**. Um rótulo “Made in China” não resolve a questão. A NF-e, a declaração de importação, o contrato e a trajetória do lote podem mudar a resposta.

**Siglas para a conversa.** NCM é a Nomenclatura Comum do Mercosul, que classifica a mercadoria. SKU é o código interno do produto. A Tarifa Externa Comum (TEC) orienta o Imposto de Importação (II). A TIPI é a tabela do Imposto sobre Produtos Industrializados (IPI). O ICMS é estadual. ST designa substituição tributária, DIFAL é diferencial de alíquotas e FCP é o fundo estadual de combate à pobreza. A NF-e registra a operação com a mercadoria, o CT-e documenta o transporte e a Duimp declara a importação.

## 8. Rotina de atualização e resposta do bot

- **Diariamente e antes de cada operação.** Consulte a [tabela NCM pública documentada pela Receita](https://www.gov.br/receitafederal/pt-br/assuntos/aduana-e-comercio-exterior/classificacao-fiscal-de-mercadorias/download-ncm-nomenclatura-comum-do-mercosul), disponível em [JSON](https://portalunico.siscomex.gov.br/classif/api/publico/nomenclatura/download/json). Ela contém apenas a nomenclatura vigente. Mantenha data, ato e versão anterior. Para fatos antigos ou futuros, utilize o [histórico Classif](https://portalunico.siscomex.gov.br/classif/#/nomenclatura/avancada?perfil=publico). A tela de histórico é interativa. Se não carregar, abra o Classif e procure Nomenclatura e Histórico. Sem confirmação do intervalo aplicável, mantenha o enquadramento pendente. Mudança de descrição ou extinção de código exige revisão humana do SKU.
- **Ao importar o JSON.** Verifique os campos `Data_Ultima_Atualizacao_NCM`, `Ato` e `Nomenclaturas`. Preserve códigos como texto para manter zeros à esquerda. Há capítulos, posições e subposições no mesmo arquivo. Uma posição de quatro dígitos não é uma NCM de produto. Registre `Codigo`, `Descricao`, `Data_Inicio`, `Data_Fim` e o ato correspondente. Uma resposta vazia ou com formato diferente exige revisão antes de substituir a versão anterior.
- **Antes de sinal, embarque e registro.** Compare resoluções publicadas com tratamentos no Siscomex, medidas de defesa, restrições por fabricante e licenças. Mudanças tarifárias, antidumping ou sanitárias podem ocorrer sem qualquer alteração da tabela NCM. Registre fonte, momento da consulta, vigência, exceção, itens afetados, decisão pendente e responsável. Falha de consulta deixa o caso pendente.
- **Mensalmente e antes de fechar cada competência.** Revise apurações por empresa, estabelecimento e lote, obrigações locais, créditos, devoluções e avisos de estoque. Refaça cenários a cada mudança de regime, fornecedor, produto, embalagem, canal ou rota.
- **Conexões.** A [documentação de integração Siscomex](https://www.gov.br/siscomex/pt-br/sistemas-de-comercio-exterior/integre-seu-sistema) **(acesso não confirmado)** e a [API do Portal Único](https://docs.portalunico.siscomex.gov.br/) descrevem ambientes e requisitos. Os serviços privados dependem de habilitação e representação. Restrinja a consulta aos dados autorizados, com segregação por empresa. Este guia não ativa acesso, certificado, protocolo ou rotina externa.

### Modelo para uma resposta curta

> **Prioridade.** Antes de pagar o sinal, confirme quem importará e se o modelo tem a autorização exigida.
>
> **O que já se sabe.** Identificar vendedor, empresa e UF, produto, fase, regime e documentos vistos. Diferenciar fatos de hipóteses.
>
> **O que muda a decisão.** Até três perguntas relevantes. Exemplos incluem o responsável pela compra no exterior, a ficha técnica e o destino jurídico.
>
> **Conta e risco.** Mostrar por cenário desembolso, custo líquido de créditos comprovados, venda, tributos adicionais e margem. Marcar o que depende de consulta.
>
> **Próximo passo.** Indicar quem precisa obter qual documento, em qual portal e antes de qual evento. Citar ato, dispositivo, data e link. Não autorizar embarque ou pagamento em nome do cliente.

### Testes de qualidade

1. “Meu fornecedor chinês pede envio por CPF para vender depois.” Rejeitar essa via para estoque comercial comum e oferecer importação por PJ, canal permitido, trading regular ou compra interna documentada.
2. “Pago Simples e já paguei tudo no desembaraço.” Distinguir incidências de importação, anexos da venda, equiparação, ST, monofásicos, créditos e regime na data.
3. “O porto é catarinense e a empresa paulista. Quem fica com o ICMS?” Aplicar Tema 520 e pedir contrato, destinatário legal e circulação jurídica.
4. “O marketplace repassou R$ 121. Posso declarar só isso?” Reconstruir a operação, os R$ 147 do exemplo, a comissão, o frete e a prova do que foi cobrado em nome de quem.
5. “Minha medida antidumping venceu pelo calendário.” Verificar revisão, ato posterior, escopo, empresa e vigência antes de zerar qualquer parcela.
6. “O cliente devolveu em janeiro algo vendido no ano anterior.” Checar período tributado, ocorrência fiscal, regra transitória e estoque antes de deduzir qualquer valor.
