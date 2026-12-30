import { ReadLearning } from './learning'
import { rehearse } from './rehearse'

import type { Settings } from './learning'
import type { Scenario } from './rehearse'

const WEEK = 7 * 86_400_000
const MONDAY = Date.UTC(2026, 11, 7, 12)

export const fictionalSettings: Settings = {
  team: 'Equipe de demonstração',
  owner: 'Pessoa de demonstração',
  routine: 'Preparação semanal',
  account: 'Conta de demonstração',
  authorization: 'grants-1',
  source: 'sources-1',
  instruction: 'instructions-1',
  schedule: 'Monday 09:00',
  timeZone: 'America/Sao_Paulo',
}

export function week(number: number, overrides: Partial<Scenario> = {}): Scenario {
  return {
    fire: { kind: 'scheduled', id: `week-${number}`, slot: MONDAY + (number - 1) * WEEK },
    settings: fictionalSettings,
    steps: ['calendar', 'tasks'],
    allowed: ['calendar', 'tasks'],
    data: {
      calendar: number >= 3 ? 'Visita à biblioteca' : 'Revisar a agenda',
      tasks: number >= 3 ? 'Devolver o livro' : 'Reservar o livro',
    },
    notify: true,
    ...overrides,
  }
}

export function observationFixture(options: { accept: boolean }) {
  const learning = new ReadLearning(fictionalSettings)
  const reports = [rehearse(learning, week(1)), rehearse(learning, week(2))]
  const time = week(2).fire.slot + 1000
  const proposal = learning.proposal(fictionalSettings, time)
  const accepted =
    options.accept && proposal && learning.accept(fictionalSettings, proposal.id, time)

  if (!proposal || (options.accept && !accepted)) {
    throw new Error('Fictional weeks did not produce the expected consent')
  }

  return { learning, reports, proposal }
}

type RunReport = ReturnType<typeof rehearse>

function compare(enabled: RunReport, disabled: RunReport) {
  const calls = (report: RunReport) => report.queries.early + report.queries.ordinary
  const latencyDeltaMs =
    enabled.firstUsefulMs === null || disabled.firstUsefulMs === null
      ? null
      : enabled.firstUsefulMs - disabled.firstUsefulMs

  return {
    enabled,
    disabled,
    latencyDeltaMs,
    extraQueries: Math.max(0, calls(enabled) - calls(disabled)),
    avoidedCalls: Math.max(0, calls(disabled) - calls(enabled)),
    sameAnswer: JSON.stringify(enabled.answer) === JSON.stringify(disabled.answer),
  }
}

export function runSimulation() {
  const enabled = observationFixture({ accept: true })
  const disabled = observationFixture({ accept: false })

  disabled.learning.disable(fictionalSettings, week(2).fire.slot + 1000)
  const third = week(3)
  const fourth = week(4, {
    settings: { ...fictionalSettings, instruction: 'instructions-2' },
    steps: ['tasks', 'calendar'],
  })
  const weeks = [third, fourth].map((scenario) =>
    compare(rehearse(enabled.learning, scenario), rehearse(disabled.learning, scenario)),
  )
  const afterChange = enabled.learning.history(fourth.settings, fourth.fire.slot + 1000)

  // Each scenario replays week 3 with the same events, inputs and costs in both arms.
  const scenarios = {
    withStartup: week(3, { analysisStartupMs: 50 }),
    timeZoneChanged: week(3, {
      settings: { ...fictionalSettings, timeZone: 'America/Manaus' },
    }),
    permissionRevoked: week(3, {
      settings: { ...fictionalSettings, authorization: 'revoked' },
      allowed: ['calendar'],
    }),
    sourceUnavailable: week(3, { unavailable: 'tasks' }),
    longWait: week(3, { waitMs: 100 }),
    skipped: week(3, { skip: true }),
  }
  const replays = Object.fromEntries(
    Object.entries(scenarios).map(([name, scenario]) => {
      const trial = observationFixture({ accept: true })
      const control = observationFixture({ accept: false })

      control.learning.disable(fictionalSettings, week(2).fire.slot + 1000)
      const comparison = compare(
        rehearse(trial.learning, scenario),
        rehearse(control.learning, scenario),
      )

      return [
        name,
        {
          ...comparison,
          history: trial.learning.history(scenario.settings, scenario.fire.slot + 1000),
        },
      ]
    }),
  )
  const closed = observationFixture({ accept: true }).learning

  closed.disable(fictionalSettings, third.fire.slot)
  const restored = compare(rehearse(closed, third), weeks[0]!.disabled)

  closed.forget(fictionalSettings, third.fire.slot + 1000)

  return {
    observation: {
      reports: enabled.reports,
      proposal: enabled.proposal,
    },
    weeks,
    replays,
    afterChange,
    disabled: {
      restored,
      historyAfterForget: closed.history(fictionalSettings, third.fire.slot + 1000),
    },
    decision: 'off',
  }
}

function measureLocalClock() {
  const scenarios = [week(3), week(3, { analysisStartupMs: 50 }), week(3, { waitMs: 100 })]
  const sample = (scenario: Scenario, accept: boolean) => {
    const { learning } = observationFixture({ accept })
    const started = performance.now()

    rehearse(learning, scenario, Bun.sleepSync)

    return Math.round((performance.now() - started) * 100) / 100
  }

  return scenarios.map((scenario) => {
    const pairedMs = Array.from({ length: 7 }, (_, index) => {
      if (index % 2 === 0) {
        return { enabled: sample(scenario, true), disabled: sample(scenario, false) }
      }
      const disabled = sample(scenario, false)

      return { enabled: sample(scenario, true), disabled }
    })

    return {
      startupMs: scenario.analysisStartupMs ?? 0,
      waitMs: scenario.waitMs ?? 0,
      pairedMs,
    }
  })
}

if (import.meta.main) {
  const localClock = process.argv.includes('--wall-clock') ? measureLocalClock() : undefined

  console.log(JSON.stringify({ ...runSimulation(), localClock }, null, 2))
}
