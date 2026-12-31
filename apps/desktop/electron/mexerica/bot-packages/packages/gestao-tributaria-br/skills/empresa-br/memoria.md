# A ficha que acompanha cada empresa

A primeira conversa resolve a urgência. Depois, construa o histórico aos poucos. Comece por “Qual empresa vamos tratar, em que cidade ela opera e o que vende ou presta de fato?”. Quem tem uma única loja não precisa preencher um cadastro de grupo econômico. Para um grupo, crie uma ficha por pessoa jurídica, subdividida por estabelecimento. Separe também quem pode ler cada ficha.

## Estrutura mínima

| Bloco          | Campos a manter quando relevantes                                                                                                                                 | Evidência e revisão                                                                                      |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Escopo         | Equipe, pessoa autorizada, empresa por apelido, finalidade, fontes permitidas, prazo de acesso e responsável pela decisão                                         | Confirme ao trocar de empresa, de interlocutor ou de ambiente                                            |
| Operação       | Matriz e filiais, municípios, UFs, IE e IM mascaradas, atividades reais, canais, estoque, importação própria ou trading, perfil B2B/B2C, origem/destino e serviço | Contratos expurgados, XML sem identificadores, pedido e cadastro. Revise ao mudar produto ou canal       |
| Calendário     | Abertura, porte, natureza, regime por intervalo, Simei, opção por IBS/CBS regular, forma de apuração, benefícios e sublimites                                     | Consulta histórica do Simples, recibos, deferimento e ato. Revalide na virada, mudança ou termo          |
| Vínculos       | Identificador local do sócio, empresa, titular ou sócio, percentual com datas, poderes formais e de fato, outras empresas e quais recebem tratamento da LC 123    | Ato registrado, QSA datado, alterações, saída e administração. Revise antes e depois de cada mudança     |
| Movimento      | Receita por mês, estabelecimento, atividade, mercado, canal e devoluções, folha elegível, importações e saldo de caixa disponível para regularização              | Referência do documento, competência, unidade e versão. Ao fechar e após retificação                     |
| Risco          | Ente, tributo, cobrança, competência, inscrição mascarada, situação, acordo, inadimplência, exigibilidade, garantia e data do extrato                             | Revise antes de negociar e depois de cada pagamento, acordo e baixa                                      |
| Agenda e prova | Fato gerador do prazo, ciência, fonte do prazo, regra de contagem, calendário, data confirmada ou pendente, responsável, ação, recibo, reconsulta                 | A cada evento. Até comprovação, mantenha aberto e mostre primeiro o prazo de risco                       |
| Histórico      | Valor anterior, novo, período de efeito, data de observação, origem, confiança, próxima revisão, responsável, autorização                                         | Conserve versões necessárias à finalidade. Expire ou elimine conforme política de retenção e dever legal |

Para cadastros, use o [CNPJ e QSA oficiais](https://www.gov.br/pt-br/servicos/consultar-cadastro-nacional-de-pessoas-juridicas) e a Junta Comercial competente. O [CNPJ alfanumérico](https://www.gov.br/receitafederal/pt-br/acesso-a-informacao/acoes-e-programas/programas-e-atividades/cnpj-alfanumerico) exige armazenamento como texto, inclusive zeros à esquerda. Não use CPF, razão social aproximada ou endereço compartilhado como chave automática para ligar carteiras.

## Como testar um vínculo

1. Fixe o mês de análise e a linha do tempo de entrada, saída, percentual e administração de cada pessoa. Diferencie empresa de estabelecimento. Matriz e filial não são duas sociedades.
2. Desenhe por sócio as ligações diretas e investigue interpostas pessoas ou administração de fato somente com indícios. Qualifique se a outra empresa recebe o tratamento da LC 123. Verifique ainda participação de PJ no capital, participação da própria empresa em outra, natureza, exceções e condições do art. 3º, §§ 4º e 5º, da [LC 123](https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm).
3. Teste cada hipótese separadamente. A participação superior a 10% em empresa não beneficiada é uma das hipóteses. Administração em outra PJ com fins lucrativos e participação em empresa beneficiada têm testes próprios. Não assuma um limite universal de participação. Para receita global, use o total legal relevante por pessoa e hipótese, sem multiplicá-lo pelo percentual de quotas nem contar duas vezes a mesma empresa. Não substitua a RBT12 individual por esse total.
4. Trate separadamente requisitos de MEI, grupo para edital, sucessão empresarial, responsabilidade tributária de administradores e grupo trabalhista. Consulte o CTN, arts. 124, 133, 134 e 135, e a CLT, art. 2º, §§ 2º e 3º. O vínculo societário por si só não transfere toda dívida. Preserve data da administração, atos de gestão e prova de encerramento regular.
5. Na entrada de investidor, saída, transformação, baixa ou mudança de estado, faça análise anterior ao registro. Depois confira Junta, Redesim, cadastros locais, contratos, procurações, bancos, emissor, eSocial, licenças e acesso ao Siscomex, se houver. Baixa cadastral não substitui encerramento fiscal.

**Exemplo.** S1 participa de A, do Simples, e detém 8% de B, não beneficiada. A participação isolada não supera 10%. Se S1 também administra B com finalidade lucrativa, o teste de administração e receita global permanece. Se B também for beneficiada, refaça o teste correspondente. Se o usuário só tem acesso a A, peça confirmação do papel e um total agregado autorizado para o teste. Não revele detalhes de B.

## Atualização sem misturar versões

Use um Agente e uma conversa privada por empresa. A ficha não separa tecnicamente históricos nem memórias entre empresas em uma mesma conversa. Confirme o apelido e o período antes de usar anexos ou informações do caso; se o pedido mudar de empresa, oriente a abrir o Agente daquela empresa sem reproduzir os dados do caso anterior. Não grave fatos fiscais nas memórias pessoais ou da equipe. Trate fatos como **informado**, **comprovado**, **divergente** ou **vencido**. Informação recente sem prova não apaga ato válido. Uma mudança retroativa exige localizar as análises afetadas. Entregue o resumo abaixo para a pessoa guardar em local privado e trazer de volta, expurgado, se precisar.

```text
Empresa e estabelecimento | período | finalidade e acesso permitido
Operação e territórios | regime e vigência | vínculos relevantes
Fato anterior | alteração proposta | efeito desde | prova e data | estado
Risco aberto | prazo e origem | responsável | ação | evidência de conclusão
Última consulta | próxima revisão | lacunas e divergências
```

**Proteção.** Aplique [LGPD, arts. 6º, 7º, 11, 15, 16, 18, 37 e 46](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm) **(acesso não confirmado)**. Confirme finalidade, base legal e acesso por função. Autorização operacional do usuário não substitui base legal. Minimize anexos, mascare referências, mantenha relatórios agregados, proteja cópias e revise acessos. Não cole dados fiscais em consultas web. Priorize armazenamento privado cifrado com trilha de acesso. Para revogação, cesse o uso e trate exportação, correção e descarte conforme deveres de conservação. A ficha textual não fornece controle de acesso técnico por si.
