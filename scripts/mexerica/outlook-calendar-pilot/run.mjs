import { createCalendarReader } from './calendar.mjs'

const accountId = 'synthetic-outlook-account'
const calendarId = 'synthetic-calendar'
const refuse = process.argv.includes('--refuse-second-page')
const reader = createCalendarReader({
  accountId,
  credential: {
    accountId,
    kind: 'delegated-calendar',
    scopes: ['Calendars.ReadBasic'],
    accessToken: 'synthetic-token',
  },
  selectedCalendarIds: [calendarId],
  fetchPage: async (url) => {
    if (url.pathname === '/v1.0/me/calendars') {
      return Response.json({ value: [{ id: calendarId, name: 'Synthetic calendar' }] })
    }
    if (!url.searchParams.has('$skiptoken')) {
      const next = new URL(url)

      next.searchParams.set('$skiptoken', 'second-page')

      return Response.json({ value: [], '@odata.nextLink': next.href })
    }
    if (refuse) return new Response(null, { status: 403 })

    return Response.json({
      value: [
        {
          id: 'synthetic-occurrence',
          start: { dateTime: '2026-03-08T05:00:00.0000000', timeZone: 'UTC' },
          end: { dateTime: '2026-03-09T04:00:00.0000000', timeZone: 'UTC' },
          showAs: 'busy',
          isAllDay: true,
          isCancelled: false,
        },
      ],
    })
  },
})

console.log(
  JSON.stringify(
    {
      calendars: await reader.listCalendars(),
      availability: await reader.availability({
        calendarIds: [calendarId],
        start: '2026-03-08T00:00:00-05:00',
        end: '2026-03-09T00:00:00-04:00',
      }),
    },
    null,
    2,
  ),
)
