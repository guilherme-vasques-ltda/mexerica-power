// Made-up Google event for the states of saving a new time (MEP-2661), with Google simulated:
// ?saving=ok|slow|refused|timeout|changed, and &allday for a whole-day event.
const at = (hour: number) => {
  const day = new Date()

  day.setHours(hour, 0, 0, 0)

  return day.toISOString()
}
const later = <T>(value: () => T) =>
  new Promise<T>((resolve) => setTimeout(resolve, 800)).then(value)

/** An answer as the app receives it from main. */
const answered = (status: number, code: string) =>
  new Error(
    `__ATLAS_API_ERROR__${JSON.stringify({
      message: 'O Google não permite isso nesta agenda.',
      code,
      details: { status },
    })}`,
  )

const dayText = (date: string) => new Date(date).toLocaleDateString('en-CA')

export function savingDemo(scenario: string | null, allDay: boolean) {
  let event = {
    id: 'review',
    source: 'google' as const,
    accountId: 'work',
    calendarId: 'team',
    calendarName: 'Equipe de produto',
    title: 'Revisão do pedido',
    start: allDay ? dayText(at(10)) : at(10),
    end: allDay ? dayText(at(34)) : at(11),
    allDay,
    location: 'Sala Tangerina',
    attendees: [],
    recurring: false,
    canEdit: true,
    htmlLink: null,
    version: '1',
  }

  return {
    mexericaGoogleCalendarList: () => ({
      google: { available: true },
      feeds: { available: false },
      feedList: [],
      accounts: [
        {
          id: 'work',
          email: 'ana@example.test',
          label: 'Trabalho',
          status: 'active',
          hiddenCalendarIds: [],
          createdAt: at(0),
        },
      ],
    }),
    mexericaGoogleCalendarEvents: () => ({
      events: [event],
      sources: [{ kind: 'google', id: 'work', name: 'Trabalho', status: 'complete' }],
    }),
    mexericaGoogleCalendarUpdateEvent: (_team: string, _ref: unknown, input: object) => {
      if (scenario === 'slow') return new Promise(() => {})

      return later(() => {
        if (scenario === 'refused') throw answered(403, 'google_calendar_forbidden')
        if (scenario === 'timeout') throw new Error('The operation was aborted due to timeout')
        if (scenario === 'changed') {
          event = { ...event, start: at(12), end: at(13), version: '2' }
          throw answered(409, 'google_calendar_event_changed')
        }
        event = { ...event, ...input, version: '2' }

        return event
      })
    },
  }
}
