# Piloto de leitura da agenda do Outlook

O piloto do MEP-2572 lê os calendários da conta e consulta compromissos no intervalo pedido em até 20 páginas por calendário. A simulação inclui um compromisso de dia inteiro que só chega na segunda página e dura 23 horas durante a mudança para o horário de verão.

Execute da raiz do repositório com Node.js 24.

```sh
node --test scripts/mexerica/outlook-calendar-pilot/calendar.test.mjs
node scripts/mexerica/outlook-calendar-pilot/run.mjs
node scripts/mexerica/outlook-calendar-pilot/run.mjs --refuse-second-page
```

Os dois exercícios usam respostas sintéticas e dispensam rede e credenciais. O primeiro devolve uma lista de conflitos, e o segundo devolve `incomplete` com `permission_denied`. Só `complete` com `conflicts: []` indica ausência de conflitos nas agendas selecionadas. Páginas pendentes, inválidas ou recusadas deixam a disponibilidade em aberto. O intervalo inclui seu início e exclui seu fim. O Graph expande as recorrências e inclui as exceções em `calendarView`. O piloto ignora eventos cancelados e livres e devolve apenas os campos usados para representar os conflitos.

## Continuação no produto

- Use a conta Microsoft que a pessoa autorizou para calendário e vincule a seleção de agendas a essa conta. Ao construir `createCalendarReader`, forneça metadados do consentimento delegado verificados pelo serviço, incluindo o identificador interno e a permissão de calendário. O piloto usa `Calendars.ReadBasic` e admite `Calendars.Read` quando já concedida ao serviço de calendário.
- Use `listCalendars()` para oferecer opções de seleção. Depois passe as escolhas autorizadas em `selectedCalendarIds` e forneça em `calendarIds` as agendas pedidas na consulta. O adaptador de rede deve preservar `redirect: 'error'` e os cabeçalhos também na paginação. A URL de continuação deve se limitar ao mesmo endpoint do Graph e ao intervalo solicitado.
- Valide uma conta de teste autorizada antes de ativar. Confira compromissos com recorrência, horários locais, recusas de calendário compartilhado e paginação com o formato real da conta. Compare a cobertura com o caminho atual e preserve as ações de escrita e o consentimento independente de e-mail. Esta entrega vive em `scripts/` e o aplicativo e o servidor continuam compatíveis com suas versões anteriores.

Referências da Microsoft Graph para [listar calendários](https://learn.microsoft.com/graph/api/user-list-calendars), [consultar `calendarView`](https://learn.microsoft.com/graph/api/calendar-list-calendarview) e [seguir a paginação](https://learn.microsoft.com/graph/paging).
