import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { errorHandler } from '@/lib/errors'

import { automationRuns, calendarAutomation } from './automation-runs'
import { MEXERICA_HOME_CAPABILITIES, createMexericaHomeRoutes, homeCapabilities } from './routes'

import type { CalendarTrigger } from './automation-runs'
import type { BotSection } from './sections'
import type { BotSectionsDoc, BotSectionsStore } from './sections-store'
import type { TeamAuthVariables } from '@/middleware/auth'

const TEAM = 'team-1'
const NOW = new Date('2026-12-11T13:30:00Z')

function memoryStore(): BotSectionsStore & { docs: Map<string, BotSectionsDoc> } {
  const docs = new Map<string, BotSectionsDoc>()
  const key = (teamId: string, userId: string) => `${teamId}:${userId}`

  return {
    docs,
    read: async (teamId, userId) => structuredClone(docs.get(key(teamId, userId)) ?? null),
    replace: async (teamId, userId, expectedRevision, sections, now) => {
      const current = docs.get(key(teamId, userId))

      if ((current?.revision ?? 0) !== expectedRevision) return null
      const next: BotSectionsDoc = {
        _id: current?._id ?? (undefined as never),
        teamId,
        userId,
        sections: structuredClone(sections),
        revision: expectedRevision + 1,
        createdAt: current?.createdAt ?? now,
        updatedAt: now,
      }

      docs.set(key(teamId, userId), next)

      return structuredClone(next)
    },
  }
}

function trigger(over: Partial<CalendarTrigger>): CalendarTrigger {
  return {
    id: 'a1',
    name: 'Daily summary',
    triggerType: 'cron',
    cronExpression: '0 8 * * *',
    timeZone: 'America/Sao_Paulo',
    enabled: true,
    targetSessionId: 'chat-1',
    canManage: true,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    ...over,
  }
}

function harness(triggers: CalendarTrigger[] = []) {
  const store = memoryStore()
  let userId = 'user-a'
  const app = new Hono<{ Variables: TeamAuthVariables }>()

  app.onError(errorHandler)
  app.use('*', async (c, next) => {
    c.set('teamId', TEAM)
    c.set('userId', userId)
    await next()
  })
  app.route(
    '/',
    createMexericaHomeRoutes({
      gateReads: false,
      store,
      triggers: async () => triggers,
      now: () => NOW,
      loops: false,
      scheduledChecks: false,
      places: false,
    }),
  )

  const put = (body: unknown) =>
    app.request('/sections', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })

  return {
    app,
    store,
    put,
    as: (id: string) => {
      userId = id
    },
  }
}

const shop: BotSection = {
  id: 'shop',
  name: 'Loja',
  collapsed: false,
  sessionIds: ['bot-1', 'bot-2'],
}

describe('capabilities', () => {
  test('announces exactly the keys the apps look for', async () => {
    const res = await harness().app.request('/capabilities')

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({
      botSections: 1,
      automationCalendar: 1,
      heldMessages: 1,
      statusSummary: 1,
      automationPermissions: 1,
    })
    expect(MEXERICA_HOME_CAPABILITIES).toEqual({
      botSections: 1,
      automationCalendar: 1,
      heldMessages: 1,
      statusSummary: 1,
      automationPermissions: 1,
    })
  })

  test('announces automations by place only while they are on, and serves them only then', async () => {
    expect(homeCapabilities(false, false, false, true)).toMatchObject({ placeAutomations: 1 })
    expect(homeCapabilities(false)).not.toHaveProperty('placeAutomations')
    const off = createMexericaHomeRoutes({
      loops: false,
      gateReads: false,
      scheduledChecks: false,
      places: false,
    })
    const res = await off.request(`/place-automations/${'a'.repeat(24)}/crossings`, {
      method: 'POST',
    })

    expect(res.status).toBe(404)
  })

  test('announces loops only while they are on, and serves them only then', async () => {
    const on = new Hono<{ Variables: TeamAuthVariables }>()

    on.route(
      '/',
      createMexericaHomeRoutes({
        loops: true,
        gateReads: false,
        scheduledChecks: false,
        places: false,
      }),
    )
    expect(homeCapabilities(true)).toEqual({
      botSections: 1,
      automationCalendar: 1,
      heldMessages: 1,
      statusSummary: 1,
      automationPermissions: 1,
      loops: 1,
    })
    expect(homeCapabilities(false)).toEqual({
      botSections: 1,
      automationCalendar: 1,
      heldMessages: 1,
      statusSummary: 1,
      automationPermissions: 1,
    })
    expect(await (await on.request('/capabilities')).json()).toEqual(homeCapabilities(true))
    expect((await harness().app.request('/loops')).status).toBe(404)
  })

  test('announces scheduledChecks only while they are on, and serves them only then', async () => {
    const on = new Hono<{ Variables: TeamAuthVariables }>()

    on.route(
      '/',
      createMexericaHomeRoutes({
        loops: false,
        gateReads: false,
        scheduledChecks: true,
        places: false,
      }),
    )
    expect(await (await on.request('/capabilities')).json()).toEqual({
      botSections: 1,
      automationCalendar: 1,
      heldMessages: 1,
      statusSummary: 1,
      automationPermissions: 1,
      scheduledChecks: 1,
    })
    expect((await harness().app.request('/scheduled-checks')).status).toBe(404)
  })

  test('announces gateReads only while checks by reads are on, and serves them only then', async () => {
    const on = new Hono<{ Variables: TeamAuthVariables }>()
    const id = 'a'.repeat(24)

    on.route(
      '/',
      createMexericaHomeRoutes({
        loops: false,
        gateReads: true,
        scheduledChecks: false,
        places: false,
      }),
    )
    expect(homeCapabilities(false, true)).toEqual({
      botSections: 1,
      automationCalendar: 1,
      heldMessages: 1,
      statusSummary: 1,
      automationPermissions: 1,
      gateReads: 1,
    })
    expect(homeCapabilities(true, true)).toEqual({
      botSections: 1,
      automationCalendar: 1,
      heldMessages: 1,
      statusSummary: 1,
      automationPermissions: 1,
      loops: 1,
      gateReads: 1,
    })
    expect(homeCapabilities(false, false)).toEqual({
      botSections: 1,
      automationCalendar: 1,
      heldMessages: 1,
      statusSummary: 1,
      automationPermissions: 1,
    })
    expect(await (await on.request('/capabilities')).json()).toEqual(homeCapabilities(false, true))
    expect((await harness().app.request(`/trigger-gate-reads/${id}`)).status).toBe(404)
    expect(
      (await harness().app.request(`/trigger-gate-reads/${id}/test`, { method: 'POST' })).status,
    ).toBe(404)
  })
})

describe('status-summary', () => {
  const summaryApp = (who: Record<string, unknown> = { sessionId: 'session-demo' }) => {
    const app = new Hono<{ Variables: TeamAuthVariables }>()

    app.onError(errorHandler)
    app.use('*', async (c, next) => {
      c.set('teamId', TEAM)
      c.set('userId', 'user-a')
      for (const [key, value] of Object.entries(who)) c.set(key as never, value as never)
      await next()
    })
    app.route('/', createMexericaHomeRoutes({ now: () => NOW, loops: false, statusReaders: {} }))

    return app
  }

  test.each([
    ['without an app session', {}],
    ['for an agent run', { sessionId: 'session-demo', agentRun: true }],
    ['for a CLI token', { sessionId: 'session-demo', cliToken: { kind: 'personal' } }],
  ])('is not found %s', async (_, who) => {
    expect((await summaryApp(who).request('/status-summary')).status).toBe(404)
  })

  test('answers the contract shape from the injected readers', async () => {
    const app = new Hono<{ Variables: TeamAuthVariables }>()

    app.onError(errorHandler)
    app.use('*', async (c, next) => {
      c.set('teamId', TEAM)
      c.set('userId', 'user-a')
      c.set('sessionId', 'session-demo')
      await next()
    })
    app.route(
      '/',
      createMexericaHomeRoutes({
        now: () => NOW,
        loops: false,
        statusReaders: {
          questionsWaitingForYou: () => Promise.resolve(undefined),
          tasksDone: async () => 3,
        },
        stillMember: async () => true,
      }),
    )

    const res = await app.request('/status-summary')

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({
      asOf: '2026-12-11T13:30:00.000Z',
      windowStart: '2026-12-04T13:30:00.000Z',
      windowDays: 7,
      facts: { tasksDone: 3 },
    })
  })
})

describe('status-summary after access is lost', () => {
  test('a membership removed while the counts were read gets 403 and no facts', async () => {
    const app = new Hono<{ Variables: TeamAuthVariables }>()
    const asked: string[] = []

    app.onError(errorHandler)
    app.use('*', async (c, next) => {
      c.set('teamId', TEAM)
      c.set('userId', 'user-a')
      c.set('sessionId', 'session-demo')
      await next()
    })
    app.route(
      '/',
      createMexericaHomeRoutes({
        now: () => NOW,
        loops: false,
        statusReaders: {
          questionsWaitingForYou: async () => 2,
          tasksDone: async () => {
            asked.push('read')

            return 9
          },
        },
        stillMember: async (userId, teamId) => {
          asked.push(`${userId}@${teamId}`)

          return false
        },
      }),
    )

    const res = await app.request('/status-summary')
    const body = await res.text()

    expect(res.status).toBe(403)
    expect(asked).toEqual(['read', `user-a@${TEAM}`])
    expect(body).not.toContain('facts')
  })
})

describe('sections', () => {
  test('starts empty at revision 0', async () => {
    const res = await harness().app.request('/sections')

    expect(await res.json()).toEqual({ sections: [], revision: 0, updatedAt: null })
  })

  test('saves, reads back and counts revisions', async () => {
    const h = harness()
    const first = await h.put({ expectedRevision: 0, sections: [shop] })

    expect(first.status).toBe(200)
    expect(await first.json()).toMatchObject({ revision: 1, sections: [shop] })

    const second = await h.put({ expectedRevision: 1, sections: [{ ...shop, collapsed: true }] })

    expect(await second.json()).toMatchObject({ revision: 2, sections: [{ collapsed: true }] })
    expect(await (await h.app.request('/sections')).json()).toMatchObject({ revision: 2 })
  })

  test('a stale device gets 409 with what is saved now', async () => {
    const h = harness()

    await h.put({ expectedRevision: 0, sections: [shop] })
    const stale = await h.put({ expectedRevision: 0, sections: [] })
    const { error: body } = (await stale.json()) as { error: { code: string; details: unknown } }

    expect(stale.status).toBe(409)
    expect(body.code).toBe('bot_sections_changed')
    expect(body.details).toMatchObject({ revision: 1, sections: [shop] })
  })

  test('each person keeps their own Sessions', async () => {
    const h = harness()

    await h.put({ expectedRevision: 0, sections: [shop] })
    h.as('user-b')
    expect(await (await h.app.request('/sections')).json()).toMatchObject({
      revision: 0,
      sections: [],
    })
  })

  test.each([
    [
      'repeated names, in any case',
      [shop, { ...shop, id: 'other', name: ' loja ', sessionIds: [] }],
    ],
    ['repeated ids', [shop, { ...shop, name: 'Outra', sessionIds: [] }]],
    [
      'a Bot in two Sessions',
      [shop, { id: 'b', name: 'B', collapsed: false, sessionIds: ['bot-1'] }],
    ],
    ['an empty name', [{ ...shop, name: '   ' }]],
    ['a name over 40 characters', [{ ...shop, name: 'x'.repeat(41) }]],
    ['an id with spaces', [{ ...shop, id: 'a b' }]],
    ['a Bot id over 64 characters', [{ ...shop, sessionIds: ['x'.repeat(65)] }]],
  ])('refuses %s', async (_label, sections) => {
    const h = harness()
    const res = await h.put({ expectedRevision: 0, sections })

    expect(res.status).toBe(400)
    expect(h.store.docs.size).toBe(0)
  })

  test('refuses a body over 256 KB before reading it', async () => {
    const h = harness()
    const res = await h.put({
      expectedRevision: 0,
      sections: [shop],
      padding: 'x'.repeat(256 * 1024),
    })

    expect(res.status).toBe(413)
    expect(h.store.docs.size).toBe(0)
  })

  test('takes the largest valid layout', async () => {
    const h = harness()
    const sections = Array.from({ length: 50 }, (_, index) => ({
      id: `s${String(index)}`,
      name: `Sessão ${String(index)}`,
      collapsed: false,
      sessionIds: Array.from({ length: 40 }, (_, bot) =>
        `${String(index)}-${String(bot)}-`.padEnd(36, 'f'),
      ),
    }))

    expect((await h.put({ expectedRevision: 0, sections })).status).toBe(200)
  })

  test('drops fields it does not know, so a newer app cannot store them here', async () => {
    const h = harness()
    const res = await h.put({ expectedRevision: 0, sections: [{ ...shop, color: 'red' }] })

    expect(res.status).toBe(200)
    expect([...h.store.docs.values()][0]!.sections[0]).toEqual(shop)
  })

  test('collapsed defaults to open when an app leaves it out', async () => {
    const h = harness()
    const { collapsed: _collapsed, ...open } = shop

    await h.put({ expectedRevision: 0, sections: [open] })
    expect([...h.store.docs.values()][0]!.sections[0]!.collapsed).toBe(false)
  })
})

describe('automation calendar', () => {
  const window = '?from=2026-12-01T03:00:00Z&to=2026-12-03T03:00:00Z'

  test('lists each scheduled time in the window, in the automation time zone', async () => {
    const res = await harness([trigger({})]).app.request(`/automation-runs${window}`)
    const body = (await res.json()) as {
      runs: { at: string; state: string }[]
      automations: unknown[]
    }

    expect(res.status).toBe(200)
    expect(body.runs.map((run) => run.at)).toEqual([
      '2026-12-01T11:00:00.000Z',
      '2026-12-02T11:00:00.000Z',
    ])
    expect(body.runs.every((run) => run.state === 'past')).toBe(true)
    expect(body.automations).toEqual([
      {
        id: 'a1',
        name: 'Daily summary',
        enabled: true,
        canManage: true,
        targetSessionId: 'chat-1',
        scheduleDescription: null,
        cronExpression: '0 8 * * *',
        timeZone: 'America/Sao_Paulo',
        anomalies: [],
      },
    ])
  })

  test('a paused automation is listed without runs, and webhooks are left out', async () => {
    const res = await harness([
      trigger({ enabled: false }),
      trigger({ id: 'w1', triggerType: 'webhook', cronExpression: undefined }),
    ]).app.request(`/automation-runs${window}`)
    const body = (await res.json()) as { runs: unknown[]; automations: { id: string }[] }

    expect(body.runs).toEqual([])
    expect(body.automations.map((row) => row.id)).toEqual(['a1'])
  })

  test.each([
    ['a missing end', '?from=2026-12-01T00:00:00Z'],
    ['an end before the start', '?from=2026-12-02T00:00:00Z&to=2026-12-01T00:00:00Z'],
    ['more than 45 days', '?from=2026-11-01T00:00:00Z&to=2026-12-31T00:00:00Z'],
    ['a date that is not one', '?from=yesterday&to=2026-12-01T00:00:00Z'],
  ])('refuses %s', async (_label, query) => {
    expect((await harness([trigger({})]).app.request(`/automation-runs${query}`)).status).toBe(400)
  })
})

describe('run states', () => {
  const from = new Date('2026-12-09T00:00:00Z')
  const to = new Date('2026-12-13T00:00:00Z')

  test('upcoming after now, missed and failed where the server recorded them', () => {
    const { runs } = automationRuns(
      [
        trigger({
          missedRunAt: new Date('2026-12-09T11:00:20Z'),
          lastFiredAt: new Date('2026-12-10T11:00:05Z'),
          failedRunCount: 1,
        }),
      ],
      from,
      to,
      NOW,
    )

    expect(runs.map((run) => [run.at.slice(0, 10), run.state])).toEqual([
      ['2026-12-09', 'missed'],
      ['2026-12-10', 'failed'],
      ['2026-12-11', 'past'],
      ['2026-12-12', 'upcoming'],
    ])
  })

  test('each recorded missed run keeps its reason; a Run now never takes a scheduled time', () => {
    const { runs } = automationRuns(
      [
        trigger({
          // Left by a dropped Run now: the history places it, so it marks no scheduled time.
          missedRunAt: new Date('2026-12-10T11:00:30Z'),
          runAnomalies: [
            {
              id: 'scheduled:2026-12-09T11:00:00.000Z',
              kind: 'scheduled',
              at: new Date('2026-12-09T11:00:00Z'),
              reason: 'did-not-run',
            },
            {
              id: 'manual:fire:m1',
              kind: 'manual',
              at: new Date('2026-12-10T11:00:30Z'),
              firedAt: new Date('2026-12-10T11:00:30Z'),
              reason: 'cut-off-after-tools',
            },
            // Recorded before reasons were known.
            {
              id: 'scheduled:2026-12-11T11:00:00.000Z',
              kind: 'scheduled',
              at: new Date('2026-12-11T11:00:00Z'),
            },
          ],
        }),
      ],
      from,
      to,
      NOW,
    )

    expect(runs.map((run) => [run.at.slice(0, 10), run.state, run.reason, run.anomalyId])).toEqual([
      ['2026-12-09', 'missed', 'did-not-run', 'scheduled:2026-12-09T11:00:00.000Z'],
      ['2026-12-10', 'past', undefined, undefined],
      ['2026-12-11', 'missed', undefined, 'scheduled:2026-12-11T11:00:00.000Z'],
      ['2026-12-12', 'upcoming', undefined, undefined],
    ])
  })

  test('a fire kept without a slot marks none, and a marker its entry names shows once', () => {
    const { runs } = automationRuns(
      [
        trigger({
          // The sweep's 11:00 of the 10th, whose fire arrived at 11:25:00.123 and was cut off.
          missedRunAt: new Date('2026-12-10T11:25:00.123Z'),
          runAnomalies: [
            {
              id: 'scheduled:fire:old-message',
              kind: 'scheduled',
              at: new Date('2026-12-09T11:00:00Z'),
              firedAt: new Date('2026-12-09T11:00:00Z'),
              reason: 'did-not-run',
            },
            {
              id: 'scheduled:2026-12-10T11:00:00.000Z',
              kind: 'scheduled',
              at: new Date('2026-12-10T11:00:00Z'),
              firedAt: new Date('2026-12-10T11:25:00.123Z'),
              reason: 'cut-off-after-tools',
            },
          ],
        }),
      ],
      from,
      to,
      NOW,
    )

    expect(runs.filter((run) => run.state === 'missed').map((run) => [run.at, run.reason])).toEqual(
      [['2026-12-10T11:00:00.000Z', 'cut-off-after-tools']],
    )
  })

  test('nothing before the automation existed or after it expires', () => {
    const { runs } = automationRuns(
      [
        trigger({
          createdAt: new Date('2026-12-10T00:00:00Z'),
          expiresAt: new Date('2026-12-11T12:00:00Z'),
        }),
      ],
      from,
      to,
      NOW,
    )

    expect(runs.map((run) => run.at.slice(0, 10))).toEqual(['2026-12-10', '2026-12-11'])
  })

  test('a schedule that runs every minute is cut and flagged', () => {
    const { runs, truncated } = automationRuns(
      [trigger({ cronExpression: '* * * * *' })],
      from,
      to,
      NOW,
    )

    expect(truncated).toBe(true)
    expect(runs).toHaveLength(400)
  })

  test('a broken expression is skipped, not fatal', () => {
    expect(automationRuns([trigger({ cronExpression: 'not cron' })], from, to, NOW)).toEqual({
      runs: [],
      truncated: false,
    })
  })
})

test('calendar entries keep their creator after activation without exposing a session', () => {
  expect(calendarAutomation(trigger({ source: 'agent', enabled: true })).source).toBe('agent')
  expect(calendarAutomation(trigger({ enabled: false })).source).toBeUndefined()
})
