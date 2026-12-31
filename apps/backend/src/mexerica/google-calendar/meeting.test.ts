// The meeting link and "only busy" the person gets, and that a Bot's answer stays as it was.
// Google is simulated.
import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import * as policy from '../connection-policy-store'

import * as agentAuth from './agent-auth'
import * as availability from './availability'
import { createEventFor, updateEventFor } from './event-changes'
import { eventsFor } from './events'
import * as model from './events-model'
import * as feeds from './feeds/feeds'
import * as tokens from './tokens'
import { calendarToolModule } from './tools'

import type { CalendarActor, CalendarEventView, Owner } from './events-model'
import type { GoogleEvent } from './google'
import type { GoogleCalendarConnection } from './store'

const owner: Owner = { userId: 'person', teamId: 'team', membership: 1 }
const person = { kind: 'person' } satisfies CalendarActor
const bot = { kind: 'bot', botId: 'bot' } satisfies CalendarActor
const connection: GoogleCalendarConnection = {
  ...owner,
  _id: new ObjectId(),
  email: 'ana@example.test',
  subject: 'ana',
  label: 'Ana',
  generation: 1,
  status: 'active',
  scopes: [],
  hiddenCalendarIds: [],
  createdAt: new Date(0),
  updatedAt: new Date(0),
}
const window = { from: '2026-12-01T00:00:00.000Z', to: '2026-12-02T00:00:00.000Z' }
const video = (uri: string) => ({ entryPoints: [{ entryPointType: 'video', uri }] })
const times = {
  start: { dateTime: '2026-12-01T10:00:00Z' },
  end: { dateTime: '2026-12-01T11:00:00Z' },
}
const made = (event: Partial<GoogleEvent>): GoogleEvent => ({
  id: 'e',
  summary: 'Event',
  ...times,
  ...event,
})

function google(items: GoogleEvent[], accessRole = 'owner') {
  return (raw: string, init: RequestInit) => {
    const url = new URL(raw)

    if (url.pathname.endsWith('/calendarList'))
      return Promise.resolve(Response.json({ items: [{ id: 'c', accessRole }] }))
    if (init.method === 'POST' || init.method === 'PATCH' || url.pathname.endsWith('/events/e'))
      return Promise.resolve(Response.json(items[0]))

    return Promise.resolve(Response.json({ items }))
  }
}

async function read(items: GoogleEvent[], accessRole?: string, actor: CalendarActor = person) {
  const { events } = await eventsFor(owner, window, actor, { fetch: google(items, accessRole) })

  return events as CalendarEventView[]
}

describe('what only the person gets of an event', () => {
  let restore: { mockRestore(): void }[]

  beforeEach(() => {
    restore = [
      spyOn(agentAuth, 'agentCalendarEnabled').mockReturnValue(false),
      spyOn(tokens, 'accessTokenFor').mockResolvedValue('fixture-token'),
      spyOn(availability, 'googleCalendarAvailable').mockReturnValue(true),
      spyOn(policy, 'enforceConfiguredConnectionPolicy').mockResolvedValue(true),
      spyOn(model, 'account').mockResolvedValue(connection),
      spyOn(model, 'accountsOf').mockResolvedValue([connection]),
      spyOn(feeds, 'feedEvents').mockResolvedValue({ events: [], sources: [] }),
      spyOn(feeds, 'feedsAvailable').mockReturnValue(false),
    ]
  })

  afterEach(() => {
    for (const spy of restore) spy.mockRestore()
  })

  test('an event without a video meeting has no link, and none is read from its text', async () => {
    const [event] = await read([
      made({
        location: 'https://meet.example.test/place',
        description: 'https://meet.example.test/text',
        conferenceData: {
          entryPoints: [{ entryPointType: 'phone', uri: 'https://meet.example.test/phone' }],
        },
      }),
    ])

    expect(event?.meetingLink).toBeNull()
    expect(event).not.toHaveProperty('busyOnly')
  })

  test('the conference wins over the Meet link, which serves when there is no video entry', async () => {
    const hangoutLink = 'https://meet.example.test/hangout'
    const events = await read([
      made({ hangoutLink, conferenceData: video('https://video.example.test/room') }),
      made({ hangoutLink }),
    ])

    expect(events.map((event) => event.meetingLink)).toEqual([
      'https://video.example.test/room',
      hangoutLink,
    ])
  })

  test.each([
    'http://meet.example.test/room',
    ['javascript', 'alert(1)'].join(':'),
    'https://user:secret@meet.example.test/room',
    'https://user@meet.example.test/room',
    'not an address',
  ])('refuses %s', async (uri) => {
    const events = await read([made({ conferenceData: video(uri) }), made({ hangoutLink: uri })])

    expect(events.map((event) => event.meetingLink)).toEqual([null, null])
  })

  const hidden = {
    location: 'Room',
    attendees: [{ email: 'guest@example.test' }],
    hangoutLink: 'https://meet.example.test/room',
  }

  test('a free/busy calendar gives only that the time is busy', async () => {
    const [event] = await read([made({ ...hidden, summary: undefined })], 'freeBusyReader')

    expect(event).toMatchObject({
      busyOnly: true,
      location: null,
      attendees: [],
      meetingLink: null,
    })
  })

  test.each(['private', 'confidential'])(
    'a %s event without a title is only busy on a read-only calendar',
    async (visibility) => {
      const item = made({ ...hidden, summary: undefined, visibility })

      expect((await read([item], 'reader'))[0]).toMatchObject({ busyOnly: true, attendees: [] })
      for (const role of ['owner', 'writer']) {
        const [event] = await read([item], role)

        expect(event).not.toHaveProperty('busyOnly')
        expect(event?.location).toBe('Room')
      }
      expect((await read([made({ ...hidden, visibility })], 'reader'))[0]).not.toHaveProperty(
        'busyOnly',
      )
    },
  )

  test('an occurrence of a repeating event keeps its own link', async () => {
    const [event] = await read([
      made({ recurringEventId: 'series', hangoutLink: hidden.hangoutLink }),
    ])

    expect(event).toMatchObject({ recurring: true, meetingLink: hidden.hangoutLink })
  })

  test('creating and changing give the person the link and a Bot nothing new', async () => {
    const deps = { fetch: google([made({ hangoutLink: hidden.hangoutLink })]) }
    const target = { accountId: connection._id.toHexString(), calendarId: 'c' }
    const input = { title: 'Event', start: times.start.dateTime, end: times.end.dateTime }
    const saved = await Promise.all([
      createEventFor(owner, target, input, person, deps),
      updateEventFor(owner, { ...target, eventId: 'e' }, {}, person, deps),
    ])
    const bots = await Promise.all([
      createEventFor(owner, target, input, bot, deps),
      updateEventFor(owner, { ...target, eventId: 'e' }, {}, bot, deps),
    ])

    for (const event of saved) expect(event.meetingLink).toBe(hidden.hangoutLink)
    for (const event of bots) expect(event).not.toHaveProperty('meetingLink')
  })

  test('the Bot tool answers exactly as before', async () => {
    const item = made({ ...hidden, summary: undefined, visibility: 'private' })
    const tools = calendarToolModule({
      enabled: () => true,
      direct: {
        conversation: () => Promise.resolve({ ...owner, sessionId: 'bot', avatar: '05-rembrandt' }),
        humanTurn: () => Promise.resolve(true),
        chatTurn: () => Promise.resolve(false),
        member: () => Promise.resolve(true),
      },
      membership: () => Promise.resolve(owner.membership),
      calendar: { fetch: google([item], 'freeBusyReader') },
    })
    const answer = await tools.handlers({
      ...owner,
      sessionId: 'bot',
      turnKey: 'turn',
      turnOrigin: 'user',
      locale: 'en',
    }).calendar_events!(window)
    const body = JSON.stringify(answer)

    expect(body).not.toContain('meetingLink')
    expect(body).not.toContain('busyOnly')
    expect(await read([item], 'freeBusyReader', bot)).toEqual([
      {
        id: 'e',
        source: 'google',
        accountId: connection._id.toHexString(),
        calendarId: 'c',
        calendarName: 'c',
        title: '',
        start: times.start.dateTime,
        end: times.end.dateTime,
        allDay: false,
        location: 'Room',
        attendees: [
          {
            email: 'guest@example.test',
            self: false,
            organizer: false,
            responseStatus: 'needsAction',
          },
        ],
        recurring: false,
        canEdit: false,
        htmlLink: null,
      },
    ])
    expect(body).toContain('guest@example.test')
  })
})
