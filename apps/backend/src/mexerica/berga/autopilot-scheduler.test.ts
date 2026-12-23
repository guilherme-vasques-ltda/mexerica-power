// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'

import { config } from '@/config'
import { mexericaBergaAutopilotConfig } from '@/config/mexerica-berga-autopilot'
import { AppError, errorHandler } from '@/lib/errors'

import { DEFAULT_DAILY_AUTO_SEND_LIMIT, MAX_DAILY_AUTO_SEND_LIMIT } from './autopilot-auto-limit'
import {
  MAX_ACCOUNTS_PER_TICK,
  MAX_CLAIMS_PER_TICK,
  scanDueAutopilot,
  startAutopilotScheduler,
  stopAutopilotScheduler,
} from './autopilot-scheduler'
import {
  DEFAULT_COOLDOWN_MINUTES,
  DEFAULT_DAILY_SCAN_LIMIT,
  DEFAULT_INTERVAL_MINUTES,
  effectiveAutoSendsToday,
  effectiveScansToday,
  nextScheduleDate,
  nextSkipScanAt,
  parseAutopilotSettingsPatch,
  toSettingsView,
} from './autopilot-settings'
import { DEFAULT_PREFERENCES } from './brief-policy'
import { createBergaRoutes } from './routes'

import type { ClaimedSchedule, FinishClaimInput, SchedulerDeps } from './autopilot-scheduler'
import type { AutopilotSettingsDoc } from './autopilot-settings'
import type { BriefPreferences } from './brief-policy'
import type { TeamAuthVariables } from '@/middleware/auth'

const scope = { teamId: 'team-1', userId: 'user-1' }
const daytime = new Date('2026-12-13T14:00:00Z') // 11:00 America/Sao_Paulo (outside quiet 22:00–08:00)
const nighttime = new Date('2026-12-14T03:00:00Z') // 00:00 America/Sao_Paulo (inside quiet 22:00–08:00)

const baseAccount = (overrides: Partial<AutopilotSettingsDoc> = {}): AutopilotSettingsDoc => ({
  ...scope,
  scheduleEnabled: true,
  paused: false,
  intervalMinutes: 30,
  dailyScanLimit: 8,
  locale: 'pt-BR',
  scansDay: '2026-12-13',
  scansToday: 2,
  nextScanAt: new Date(daytime.getTime() - 60_000),
  revision: 2,
  updatedAt: daytime,
  ...overrides,
})

function makeSchedulerHarness(
  accounts: AutopilotSettingsDoc[],
  overrides: Partial<SchedulerDeps> = {},
) {
  const queue: ClaimedSchedule[] = accounts.map((account, idx) => ({
    account,
    scanLeaseId: `lease-${String(idx + 1)}`,
  }))
  const finished: FinishClaimInput[] = []
  const disabled: { teamId: string; userId: string; scanLeaseId: string }[] = []
  const diagnosed: { teamId: string; userId: string; locale: string }[] = []
  const autoBatches: { teamId: string; userId: string; proposalIds: string[]; locale: string }[] =
    []
  const briefPrefs: BriefPreferences = { ...DEFAULT_PREFERENCES }
  const deps: Partial<SchedulerDeps> = {
    now: () => daytime,
    isShuttingDown: () => false,
    claimDue: () => Promise.resolve(queue.shift() ?? null),
    checkMembership: () => Promise.resolve('active'),
    disableEndedMember: (s, scanLeaseId) => {
      disabled.push({ ...s, scanLeaseId })

      return Promise.resolve()
    },
    readBriefPrefs: () => Promise.resolve(briefPrefs),
    pauseIfUnread: () => Promise.resolve(false),
    runDiagnostic: (s, locale, onCreated) => {
      diagnosed.push({ ...s, locale })
      onCreated?.(`prop-${String(diagnosed.length)}`)

      return Promise.resolve({ checked: 1, created: 1, failed: 0 })
    },
    runAutoNudges: (s, proposalIds, locale) => {
      autoBatches.push({ ...s, proposalIds, locale })

      return Promise.resolve({ sent: 0, refused: 0 })
    },
    finishClaim: (input) => {
      finished.push(input)

      return Promise.resolve()
    },
    ...overrides,
  }

  return { deps, finished, disabled, diagnosed, autoBatches }
}

describe('Berga autopilot assisted scheduler', () => {
  test('never imports delivery or turn-runner modules (proposals-only by construction)', () => {
    const src = readFileSync(join(import.meta.dirname, 'autopilot-scheduler.ts'), 'utf8')

    expect(src).not.toContain('autopilot-deliver')
    expect(src).not.toContain('turn-runner')
    expect(src).not.toContain('deliverAutopilotReply')
  })

  test('defaults to opt-in off, validates strict settings patches, and computes local day budget', () => {
    const view = toSettingsView(null, DEFAULT_PREFERENCES, daytime)

    expect(view).toEqual({
      scheduleEnabled: false,
      paused: false,
      intervalMinutes: DEFAULT_INTERVAL_MINUTES,
      dailyScanLimit: DEFAULT_DAILY_SCAN_LIMIT,
      scansToday: 0,
      scansRemainingToday: DEFAULT_DAILY_SCAN_LIMIT,
      autonomousEnabled: false,
      dailyAutoSendLimit: DEFAULT_DAILY_AUTO_SEND_LIMIT,
      cooldownMinutes: DEFAULT_COOLDOWN_MINUTES,
      autoSendsToday: 0,
      autoSendsRemainingToday: DEFAULT_DAILY_AUTO_SEND_LIMIT,
      revision: 0,
      quietNow: false,
      focusNow: false,
      unreadPauseLimit: 5,
      unreadPauseDays: 3,
    })
    expect(effectiveScansToday({ scansDay: '2026-12-12', scansToday: 8 }, '2026-12-13')).toBe(0)
    expect(effectiveScansToday({ scansDay: '2026-12-13', scansToday: 5 }, '2026-12-13')).toBe(5)
    expect(
      effectiveAutoSendsToday({ autoSendsDay: '2026-12-12', autoSendsToday: 3 }, '2026-12-13'),
    ).toBe(0)
    expect(
      effectiveAutoSendsToday({ autoSendsDay: '2026-12-13', autoSendsToday: 2 }, '2026-12-13'),
    ).toBe(2)

    expect(
      parseAutopilotSettingsPatch({
        revision: 0,
        scheduleEnabled: true,
        intervalMinutes: 60,
        dailyScanLimit: 12,
        autonomousEnabled: true,
        dailyAutoSendLimit: 2,
        cooldownMinutes: 120,
        locale: 'pt-BR',
      }),
    ).toEqual({
      revision: 0,
      scheduleEnabled: true,
      intervalMinutes: 60,
      dailyScanLimit: 12,
      autonomousEnabled: true,
      dailyAutoSendLimit: 2,
      cooldownMinutes: 120,
      locale: 'pt-BR',
    })

    for (const invalid of [
      {},
      { revision: 0 },
      { revision: -1, scheduleEnabled: true },
      { revision: 0, intervalMinutes: 5 },
      { revision: 0, dailyScanLimit: 0 },
      { revision: 0, dailyScanLimit: 25 },
      { revision: 0, dailyAutoSendLimit: 0 },
      { revision: 0, dailyAutoSendLimit: 11 },
      { revision: 0, cooldownMinutes: 10 },
      { revision: 0, scheduleEnabled: true, fullAccess: true },
      { revision: 0, locale: 'bad locale!' },
    ]) {
      expect(() => parseAutopilotSettingsPatch(invalid)).toThrow(AppError)
    }
  })

  test('never lets the daily automatic reply limit go above 3, whatever was sent or stored', () => {
    expect(MAX_DAILY_AUTO_SEND_LIMIT).toBe(3)
    for (const sent of [3, 4, 5, 10]) {
      expect(
        parseAutopilotSettingsPatch({ revision: 0, dailyAutoSendLimit: sent }).dailyAutoSendLimit,
      ).toBe(3)
    }
    for (const stored of [5, 10]) {
      expect(
        toSettingsView(
          baseAccount({
            autonomousEnabled: true,
            dailyAutoSendLimit: stored,
            autoSendsDay: '2026-12-13',
            autoSendsToday: 1,
          }),
          DEFAULT_PREFERENCES,
          daytime,
        ),
      ).toMatchObject({ dailyAutoSendLimit: 3, autoSendsRemainingToday: 2 })
    }
  })

  test('invokes bounded autonomous nudges only when autonomousEnabled is explicitly true', async () => {
    const off = makeSchedulerHarness([baseAccount({ autonomousEnabled: false })])

    expect(await scanDueAutopilot(off.deps)).toBe(1)
    expect(off.autoBatches).toHaveLength(0)

    const on = makeSchedulerHarness([baseAccount({ autonomousEnabled: true })])

    expect(await scanDueAutopilot(on.deps)).toBe(1)
    expect(on.autoBatches).toEqual([{ ...scope, proposalIds: ['prop-1'], locale: 'pt-BR' }])
  })

  test('skips focus mode, quiet hours, and exhausted daily limit without calling diagnostics or burning budget', async () => {
    const focus = makeSchedulerHarness([baseAccount()], {
      readBriefPrefs: () => Promise.resolve({ ...DEFAULT_PREFERENCES, focus: true }),
    })

    expect(await scanDueAutopilot(focus.deps)).toBe(1)
    expect(focus.diagnosed).toHaveLength(0)
    expect(focus.finished).toMatchObject([
      { skipReason: 'focus', consumedBudget: false, scanned: false, nextScansToday: 2 },
    ])

    const quiet = makeSchedulerHarness([baseAccount()], { now: () => nighttime })

    expect(await scanDueAutopilot(quiet.deps)).toBe(1)
    expect(quiet.diagnosed).toHaveLength(0)
    expect(quiet.finished).toMatchObject([
      { skipReason: 'quiet_hours', consumedBudget: false, scanned: false, nextScansToday: 0 },
    ])
    // Midnight America/Sao_Paulo -> jumps past 08:00 quietEnd (08:01 local = 11:01Z), not 30m later.
    expect(quiet.finished[0]!.nextScanAt.toISOString()).toBe('2026-12-14T11:01:00.000Z')

    const capped = makeSchedulerHarness([baseAccount({ scansToday: 8, dailyScanLimit: 8 })])

    expect(await scanDueAutopilot(capped.deps)).toBe(1)
    expect(capped.diagnosed).toHaveLength(0)
    expect(capped.finished).toMatchObject([
      { skipReason: 'daily_limit', consumedBudget: false, scanned: false, nextScansToday: 8 },
    ])
    // 11:00 local -> jumps to 00:01 next local day (03:01Z), not 30m later.
    expect(capped.finished[0]!.nextScanAt.toISOString()).toBe('2026-12-14T03:01:00.000Z')
    expect(nextSkipScanAt('focus', DEFAULT_PREFERENCES, 30, daytime, '2026-12-13')).toEqual(
      new Date(daytime.getTime() + 30 * 60_000),
    )
    // Mid-scan lease does not shorten a 120m interval to the 15m lease expiry.
    const leased = baseAccount({
      intervalMinutes: 120,
      scanLeaseId: 'active-lease',
      nextScanAt: new Date(daytime.getTime() + 15 * 60_000),
    })

    expect(nextScheduleDate(leased, true, 120, daytime)).toEqual(
      new Date(daytime.getTime() + 120 * 60_000),
    )
  })

  test('counts budget only when AI checks run, resets on a new local day, and fails closed on unexpected errors', async () => {
    // Zero-token prefilter with 0 stalled tasks does not burn daily AI budget.
    const empty = makeSchedulerHarness([baseAccount()], {
      runDiagnostic: () => Promise.resolve({ checked: 0, created: 0, failed: 0 }),
    })

    await scanDueAutopilot(empty.deps)
    expect(empty.finished).toMatchObject([
      { scanned: true, consumedBudget: false, nextScansToday: 2 },
    ])

    // Previous day resets counter before incrementing to 1.
    const rollover = makeSchedulerHarness([baseAccount({ scansDay: '2026-12-12', scansToday: 8 })])

    await scanDueAutopilot(rollover.deps)
    expect(rollover.diagnosed).toEqual([{ ...scope, locale: 'pt-BR' }])
    expect(rollover.finished).toMatchObject([
      { scanned: true, consumedBudget: true, scansDay: '2026-12-13', nextScansToday: 1 },
    ])

    // Runtime offline backs off >= 30 min without burning budget.
    const offline = makeSchedulerHarness([baseAccount({ intervalMinutes: 15 })], {
      runDiagnostic: () => Promise.reject(new AppError(409, 'berga_runtime_offline', 'Offline')),
    })

    await scanDueAutopilot(offline.deps)
    expect(offline.finished[0]).toMatchObject({
      skipReason: 'runtime_unavailable',
      consumedBudget: false,
      nextScansToday: 2,
    })
    expect(offline.finished[0]!.nextScanAt.getTime() - daytime.getTime()).toBe(30 * 60_000)

    // Unexpected failure burns budget (fail-closed against runaway retries).
    const broken = makeSchedulerHarness([baseAccount()], {
      runDiagnostic: () => Promise.reject(new Error('gateway 500')),
    })

    await scanDueAutopilot(broken.deps)
    expect(broken.finished[0]).toMatchObject({
      skipReason: 'scan_error',
      consumedBudget: true,
      nextScansToday: 3,
    })
  })

  test('auto-disables departed team members, fails closed on unknown teams, caps per tick, and respects shutdown', async () => {
    const departed = makeSchedulerHarness([baseAccount()], {
      checkMembership: () => Promise.resolve('ended'),
    })

    expect(await scanDueAutopilot(departed.deps)).toBe(1)
    expect(departed.disabled).toEqual([{ ...scope, scanLeaseId: 'lease-1' }])
    expect(departed.diagnosed).toHaveLength(0)

    const unknown = makeSchedulerHarness([baseAccount()], {
      checkMembership: () => Promise.resolve('unknown'),
    })

    expect(await scanDueAutopilot(unknown.deps)).toBe(1)
    expect(unknown.disabled).toHaveLength(0)
    expect(unknown.diagnosed).toHaveLength(0)
    expect(unknown.finished).toMatchObject([{ consumedBudget: false, scanned: false }])

    // Caps accounts per tick at MAX_ACCOUNTS_PER_TICK even when more are queued.
    const many = Array.from({ length: MAX_ACCOUNTS_PER_TICK + 2 }, (_, idx) =>
      baseAccount({ userId: `user-${String(idx)}` }),
    )
    const cappedTick = makeSchedulerHarness(many)

    expect(await scanDueAutopilot(cappedTick.deps)).toBe(MAX_ACCOUNTS_PER_TICK)
    expect(cappedTick.diagnosed).toHaveLength(MAX_ACCOUNTS_PER_TICK)

    // Skipped accounts do not starve active diagnostics in the same tick.
    const mixed = makeSchedulerHarness([
      baseAccount({ userId: 'capped-1', scansToday: 8, dailyScanLimit: 8 }),
      baseAccount({ userId: 'capped-2', scansToday: 8, dailyScanLimit: 8 }),
      ...Array.from({ length: MAX_ACCOUNTS_PER_TICK + 1 }, (_, idx) =>
        baseAccount({ userId: `active-${String(idx)}` }),
      ),
    ])

    expect(await scanDueAutopilot(mixed.deps)).toBe(MAX_ACCOUNTS_PER_TICK + 2)
    expect(mixed.diagnosed).toHaveLength(MAX_ACCOUNTS_PER_TICK)

    // Graceful shutdown waits for an in-flight batch to finish before returning.
    let release!: () => void
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    let finishedBeforeStop = false
    const inflight = makeSchedulerHarness([baseAccount()], {
      runDiagnostic: async () => {
        await held
        finishedBeforeStop = true

        return { checked: 1, created: 0, failed: 0 }
      },
    })
    const batch = scanDueAutopilot(inflight.deps)
    const stopping = stopAutopilotScheduler(500)

    release()
    await stopping
    expect(finishedBeforeStop).toBe(true)
    expect(await batch).toBe(1)

    // Stops immediately when shutting down.
    const shuttingDown = makeSchedulerHarness([baseAccount()], { isShuttingDown: () => true })

    expect(await scanDueAutopilot(shuttingDown.deps)).toBe(0)
    expect(shuttingDown.diagnosed).toHaveLength(0)
  })

  test('disabled process flag prevents creating the scheduler timer', async () => {
    const prevFlag = process.env.MEXERICA_BERGA_AUTOPILOT_SCHEDULER
    const prevDirector = process.env.MEXERICA_BERGA_DIRECTOR
    const previous = config.mexericaBergaAutopilot
    const intervals = spyOn(globalThis, 'setInterval')

    try {
      delete process.env.MEXERICA_BERGA_AUTOPILOT_SCHEDULER
      delete process.env.MEXERICA_BERGA_DIRECTOR
      expect(mexericaBergaAutopilotConfig().schedulerEnabled).toBe(true)
      expect(mexericaBergaAutopilotConfig().directorEnabled).toBe(true)
      process.env.MEXERICA_BERGA_AUTOPILOT_SCHEDULER = 'false'
      // The same server loop also wakes the Director mode; both flags off means no timer.
      process.env.MEXERICA_BERGA_DIRECTOR = 'false'
      config.mexericaBergaAutopilot = mexericaBergaAutopilotConfig()
      startAutopilotScheduler()
      expect(intervals).not.toHaveBeenCalled()
    } finally {
      intervals.mockRestore()
      config.mexericaBergaAutopilot = previous
      if (prevFlag === undefined) delete process.env.MEXERICA_BERGA_AUTOPILOT_SCHEDULER
      else process.env.MEXERICA_BERGA_AUTOPILOT_SCHEDULER = prevFlag
      if (prevDirector === undefined) delete process.env.MEXERICA_BERGA_DIRECTOR
      else process.env.MEXERICA_BERGA_DIRECTOR = prevDirector
      await stopAutopilotScheduler()
    }
  })

  test('28 quiet or capped claims leave all four active slots, 32 skips end the tick', async () => {
    const skipped = (n: number) =>
      Array.from({ length: n }, (_, i) =>
        baseAccount({ userId: `skip-${String(i)}`, scansToday: i % 2 ? 8 : 0 }),
      )
    const active = Array.from({ length: 5 }, (_, i) =>
      baseAccount({ userId: `active-${String(i)}` }),
    )
    const quiet = new Set(
      skipped(32)
        .filter((entry) => !entry.scansToday)
        .map((entry) => entry.userId),
    )
    const prefs = ({ userId }: typeof scope) =>
      Promise.resolve({
        ...DEFAULT_PREFERENCES,
        quietStart: 600,
        quietEnd: quiet.has(userId) ? 720 : 600,
      })
    const mixed = makeSchedulerHarness([...skipped(28), ...active], { readBriefPrefs: prefs })

    expect(MAX_CLAIMS_PER_TICK).toBe(32)
    expect(MAX_ACCOUNTS_PER_TICK).toBe(4)
    expect(await scanDueAutopilot(mixed.deps)).toBe(32)
    expect(mixed.diagnosed.map((entry) => entry.userId)).toEqual(
      active.slice(0, 4).map((a) => a.userId),
    )
    expect(mixed.finished.filter((entry) => entry.skipReason === 'quiet_hours')).toHaveLength(14)
    expect(mixed.finished.filter((entry) => entry.skipReason === 'daily_limit')).toHaveLength(14)
    const full = makeSchedulerHarness([...skipped(32), ...active], { readBriefPrefs: prefs })

    expect(await scanDueAutopilot(full.deps)).toBe(32)
    expect(full.diagnosed).toEqual([])
    expect(await scanDueAutopilot(full.deps)).toBe(4)
    expect(full.diagnosed).toHaveLength(4)
  })

  test('timeout leaves the slow batch exclusive until it drains and shutdown prevents another claim', async () => {
    const held = Promise.withResolvers<undefined>()
    const started = Promise.withResolvers<undefined>()
    let shuttingDown = false
    const slow = makeSchedulerHarness([baseAccount(), baseAccount()], {
      isShuttingDown: () => shuttingDown,
      runDiagnostic: async () => {
        started.resolve(undefined)
        await held.promise

        return { checked: 1, created: 0, failed: 1 }
      },
    })
    const batch = scanDueAutopilot(slow.deps)
    const other = makeSchedulerHarness([baseAccount()])

    try {
      await started.promise
      expect(await scanDueAutopilot(other.deps)).toBe(0)
      shuttingDown = true
      await stopAutopilotScheduler(5)
      expect(slow.finished).toHaveLength(0)
      expect(await scanDueAutopilot(other.deps)).toBe(0)
    } finally {
      held.resolve(undefined)
      await batch
    }
    expect(await batch).toBe(1)
    expect(slow.finished).toMatchObject([{ skipReason: 'scan_error', consumedBudget: true }])
    expect(await scanDueAutopilot(other.deps)).toBe(1)
  })

  test('failed claim rejects only the caller and releases the batch for the next tick', async () => {
    const { deps } = makeSchedulerHarness([baseAccount()])

    await expect(
      scanDueAutopilot({ ...deps, claimDue: () => Promise.reject(new Error('claim failed')) }),
    ).rejects.toThrow('claim failed')
    expect(await scanDueAutopilot(deps)).toBe(1)
  })

  test('lost acknowledgement after finish does not record another scan_error or charge twice', async () => {
    const writes: FinishClaimInput[] = []
    const { deps } = makeSchedulerHarness([baseAccount()], {
      finishClaim: (input) => {
        writes.push(input)

        return Promise.reject(new Error('lost write acknowledgement'))
      },
    })

    expect(await scanDueAutopilot(deps)).toBe(1)
    expect(writes).toHaveLength(1)
    expect(writes[0]).toMatchObject({ consumedBudget: true, scanned: true })
  })

  test('settings routes enforce human session auth, strict body validation, and optimistic revision', async () => {
    const sampleView = toSettingsView(baseAccount(), DEFAULT_PREFERENCES, daytime)
    const updates: unknown[] = []
    const appFor = (auth: Partial<TeamAuthVariables> = {}) => {
      const app = new Hono<{ Variables: TeamAuthVariables }>()

      app.onError(errorHandler)
      app.use('*', async (c, next) => {
        c.set('sessionId', 'human')
        c.set('userId', scope.userId)
        c.set('teamId', scope.teamId)
        for (const [k, v] of Object.entries(auth)) c.set(k as keyof TeamAuthVariables, v)
        await next()
      })
      app.route(
        '/berga',
        createBergaRoutes({
          autopilotSettings: {
            read: () => Promise.resolve(sampleView),
            update: (_scope, patch) => {
              updates.push(parseAutopilotSettingsPatch(patch))

              return Promise.resolve({ ...sampleView, revision: sampleView.revision + 1 })
            },
          },
        }),
      )

      return app
    }

    for (const auth of [
      { sessionId: undefined },
      { agentRun: true as const },
      { cliToken: { id: 'tok-1', kind: 'personal' as const, name: 'cli', teamId: scope.teamId } },
      { previewConversationOwnerUserId: scope.userId },
    ]) {
      expect((await appFor(auth).request('/berga/autopilot/settings')).status).toBe(403)
      expect(
        (
          await appFor(auth).request('/berga/autopilot/settings', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ revision: 0, scheduleEnabled: true }),
          })
        ).status,
      ).toBe(403)
    }

    const app = appFor()
    const got = await app.request('/berga/autopilot/settings')

    expect(got.status).toBe(200)
    expect(await got.json()).toEqual(sampleView)

    expect(got.headers.get('Cache-Control')).toBe('private, no-store')
    for (const extra of [
      { userId: 'other' },
      { teamId: 'other' },
      { scansToday: 0 },
      { scanLeaseId: 'x' },
      { autoSend: true },
    ]) {
      const bad = await app.request('/berga/autopilot/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ revision: 2, scheduleEnabled: true, ...extra }),
      })

      expect(bad.status).toBe(400)
      expect(await bad.json()).toMatchObject({
        error: { code: 'invalid_berga_autopilot_settings' },
      })
    }

    const saved = await app.request('/berga/autopilot/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ revision: 2, scheduleEnabled: true, intervalMinutes: 60 }),
    })

    expect(saved.status).toBe(200)
    expect(await saved.json()).toMatchObject({ revision: 3 })
    expect(updates).toEqual([{ revision: 2, scheduleEnabled: true, intervalMinutes: 60 }])
  })
})
