// Made-up Google calendars in each state of MEP-2663, with Google simulated:
// ?freshness=ok|partial|stale|unread|reconnect|loading
import type { GoogleCalendarSource } from '../../shared/mexerica/google-calendar'

const now = new Date()
const at = (days: number, hour: number) =>
  new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, hour).toISOString()
const event = (accountId: string, title: string, days: number, hour: number) => ({
  id: `${accountId}-${title}`,
  source: 'google' as const,
  accountId,
  calendarId: 'primary',
  calendarName: accountId === 'home' ? 'Casa' : 'Escritório',
  title,
  start: at(days, hour),
  end: at(days, hour + 1),
  allDay: false,
  location: null,
  attendees: [],
  recurring: false,
  canEdit: false,
  htmlLink: null,
})
const events = [
  event('home', 'Dentista', 0, 10),
  event('home', 'Buscar as crianças', 1, 17),
  event('work', 'Reunião de planejamento', 0, 13),
  event('work', 'Visita ao fornecedor', -1, 11),
]
const source = (
  id: string,
  status: GoogleCalendarSource['status'],
  minutes = 2,
): GoogleCalendarSource => ({
  kind: 'google',
  id,
  name: id === 'home' ? 'Casa' : 'Escritório',
  status,
  ...(status === 'unavailable'
    ? { reason: 'failed' as const }
    : { readAt: new Date(Date.now() - minutes * 60_000).toISOString() }),
})

export function freshnessApi(scenario: string | null) {
  if (!scenario) return {}
  let reads = 0
  const officeOnly = () => events.filter((item) => item.accountId === 'work')

  return {
    mexericaGoogleCalendarList: () => ({
      google: { available: true },
      feeds: { available: false },
      feedList: [],
      accounts: ['home', 'work'].map((id) => ({
        id,
        email: `${id}@example.test`,
        label: id === 'home' ? 'Casa' : 'Escritório',
        status: scenario === 'reconnect' && id === 'home' ? 'reconnect' : 'active',
        hiddenCalendarIds: [],
        createdAt: at(-30, 9),
      })),
    }),
    mexericaGoogleCalendarEvents: () => {
      reads += 1
      if (scenario === 'loading') return new Promise(() => {})
      const work = source('work', 'complete')

      if (scenario === 'reconnect') return { events: officeOnly(), sources: [work] }
      if (scenario === 'partial') return { events, sources: [source('home', 'partial'), work] }
      if (scenario === 'unread' || (scenario === 'stale' && reads > 1))
        return { events: officeOnly(), sources: [source('home', 'unavailable'), work] }
      if (scenario === 'stale') {
        // The next read, where the first account fails.
        setTimeout(() => void readAgain(), 500)

        return { events, sources: [source('home', 'complete', 20), work] }
      }

      return { events, sources: [source('home', 'complete'), work] }
    },
  }
}

async function readAgain() {
  const { queryClient } = await import('../../src/lib/query/client')

  await queryClient.invalidateQueries({ queryKey: ['team'] })
}
