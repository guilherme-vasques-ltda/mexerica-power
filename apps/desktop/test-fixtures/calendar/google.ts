// Made-up Google accounts and events for the calendar preview: open it with ?google.
import type {
  GoogleCalendarEvent,
  GoogleCalendarState,
} from '../../shared/mexerica/google-calendar'

const today = (hour: number) => {
  const day = new Date()

  day.setHours(hour, 0, 0, 0)

  return day.toISOString()
}

const account = (id: string, email: string, label: string | null) => ({
  id,
  email,
  label,
  status: 'active' as const,
  hiddenCalendarIds: [],
  createdAt: today(0),
})

const state: GoogleCalendarState = {
  google: { available: true },
  feeds: { available: false },
  accounts: [
    account('work', 'ana@example.test', 'Trabalho'),
    account('home', 'ana.souza@example.com', null),
  ],
  feedList: [],
}

const guest = (email: string, responseStatus: string, extra: { self?: boolean } = {}) => ({
  email,
  responseStatus,
  self: false,
  organizer: false,
  ...extra,
})

const event = (
  hour: number,
  change: Partial<GoogleCalendarEvent> & { id: string; title: string },
): GoogleCalendarEvent => ({
  source: 'google',
  accountId: 'work',
  calendarId: 'team',
  calendarName: 'Equipe de produto',
  start: today(hour),
  end: today(hour + 1),
  allDay: false,
  location: null,
  attendees: [],
  recurring: false,
  canEdit: false,
  htmlLink: `https://www.google.com/calendar/event?eid=${change.id}`,
  ...change,
})

const events = [
  event(9, {
    id: 'weekly',
    title: 'Revisão semanal',
    recurring: true,
    canEdit: true,
    location: 'Sala Tangerina',
    meetingLink: 'https://meet.example.test/revisao-semanal',
    attendees: [
      { ...guest('bruno@example.test', 'accepted'), organizer: true },
      guest('ana@example.test', 'accepted', { self: true }),
      guest('carla@example.test', 'tentative'),
      guest('davi@example.test', 'needsAction'),
    ],
  }),
  event(11, {
    id: 'lunch',
    title: 'Almoço com a Carla',
    accountId: 'home',
    calendarId: 'personal',
    calendarName: 'Pessoal',
    canEdit: true,
    location: 'Cantina da praça',
  }),
  event(13, { id: 'busy', title: '', calendarName: 'Sala de reunião', busyOnly: true }),
  event(15, {
    id: 'talk',
    title: 'Palestra aberta',
    calendarName: 'Eventos da comunidade',
    location: '<b>Auditório</b> <a href="https://example.test">mapa</a>',
  }),
]

export const googleDemo = () => ({
  mexericaGoogleCalendarList: () => state,
  mexericaGoogleCalendarEvents: () => ({ events, sources: [] }),
  appOpenExternal: (url: string) => {
    document.documentElement.dataset.opened = url
  },
})
