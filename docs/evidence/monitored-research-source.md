# Conferência da fonte em respostas

O piloto acompanha uma página pública HTTPS por Agente na pesquisa do Desktop. O intervalo define quando uma nova conversa pode renovar a cópia ao pedir a leitura. **Conferir agora** permite uma tentativa manual, com cinco minutos entre tentativas. O endereço e a cópia ficam restritos ao dono do Agente. A leitura direta usa o acesso público já protegido e dispensa a conexão com Exa ou Firecrawl.

## Provas para revisão

| Caso                                                       | Resultado esperado                                                                                   | Prova automatizada                                                 |
| ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Ler uma política com 15 dias de troca                      | Mostrar a data e a origem da leitura bem-sucedida                                                    | Pesquisa em banco local com resposta fictícia                      |
| Servidor indisponível                                      | A tentativa avança. A leitura válida anterior conserva a data e recebe ressalva                      | Falha temporária simulada no mesmo teste                           |
| Exigir informação atual durante falha                      | A consulta recusa o uso da cópia antiga                                                              | Resposta de erro sem conteúdo da fonte                             |
| Política recuperada com 10 dias                            | A nova resposta usa o novo texto e registra a nova data. A resposta anterior mantém a data que usou  | Banco local e cartão renderizado com datas fixas                   |
| Perder acesso                                              | Negar a cópia quando a página deixa de ser pública ou a pessoa perde autorização durante a tentativa | Resposta de acesso negado e autorização alterada durante a leitura |
| Conferir duas vezes ao mesmo tempo                         | Fazer uma única consulta, sem chamar serviços pagos                                                  | Duas solicitações simultâneas no banco local                       |
| Atingir o limite exato de validade                         | Avisar na fonte afetada e resumir na entrada do cartão de fontes                                     | Cartão renderizado antes e no instante do vencimento               |
| Tentar configurar com outro Agente ou com endereço privado | Recusar sem ler a página                                                                             | Testes das rotas de configuração e validação do endereço           |

Para revisar visualmente, use um Agente de teste em uma equipe de desenvolvimento. Configure uma página pública fictícia e selecione **Conferir agora**. Confira que a ficha mostra as duas datas. Na conversa privada, peça a leitura da fonte acompanhada. Compare o endereço e a data no cartão com os valores exibidos na ficha. Na tela estreita e com teclado, navegue pelos campos, salve e abra a fonte. Para observar uma falha, altere a página de teste para responder temporariamente com indisponibilidade e espere o intervalo de releitura. Volte a publicar a página para confirmar a recuperação. Remova a fonte e repita o pedido.

A validação automatizada usa dados fictícios. Ainda cabe revisar visualmente no Desktop empacotado e com uma página de teste controlada. A conferência acontece por pedido e na leitura da conversa. Agendamento em segundo plano, fontes privadas, vários endereços por Agente e apresentação nativa em iOS, Android, CLI e extensão ficam para outra etapa.
