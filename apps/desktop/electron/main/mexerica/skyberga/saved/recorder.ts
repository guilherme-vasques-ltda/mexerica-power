// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What was just done, in memory only and cleaned the moment it is recorded: "save this" takes it.
import { parseInstantCommand } from '../instant.ts'
import { executorKeys, quickScrollInput } from '../quick-input.ts'
import { shortcutFor } from '../quick-runner-types.ts'

import { toSaved, unsavable } from './savable.ts'
import { cleanUrl } from './secrets.ts'

import type { SavedStep, Unsavable } from '../../../../../shared/mexerica/skyberga-saved/types.ts'
import type { StepReport } from '../step-left.ts'
import type { WorkStep } from '../work-step.ts'
import type { Target } from './phrases.ts'

/** Requests this close are one thing the person did. */
const CHAIN_MS = 3 * 60_000
const KEPT_MS = 10 * 60_000

export const SAVED_TURN = 'saved:'

type Done = SavedStep | Unsavable
type Entry = { turnId: string; items: Done[]; at: number }

/** One instant command as a step, or null for one that is nothing to do again. */
// eslint-disable-next-line sonarjs/function-return-type -- A step, or why there is none.
export function instantStep(text: string): Done | null {
  const intent = parseInstantCommand(text)

  switch (intent?.kind) {
    case 'open_app':
      return { action: 'open_app', app: intent.app }
    case 'open_url': {
      const url = cleanUrl(intent.url)

      return url ? { action: 'open_url', url } : 'secret'
    }
    case 'scroll': {
      const { direction, unit, amount, keep } = intent

      if (keep || (direction !== 'up' && direction !== 'down')) return 'other'
      const input = quickScrollInput({ direction, unit, amount })

      if (input?.action === 'keys') return { action: 'keys', keys: input.keys }

      return input?.action === 'window_scroll' ? input : 'other'
    }
    case 'history':
    case 'tab':
    case 'zoom':
      return intent.kind === 'history' && intent.action === 'undo'
        ? null
        : { action: 'keys', keys: executorKeys(shortcutFor(intent, 'darwin')) }
    case 'volume':
      return { action: 'volume', change: intent.action }
    case 'click_label':
      return 'other'
    case 'find':
    case 'clear':
    case 'control':
    case 'invalid_url':
    case undefined:
      return null
  }
}

/** The same, with the app or site the name stood for: "open YouTube" may have opened the site. */
export async function instantDone(text: string, target: Target): Promise<Done | null> {
  const step = instantStep(text)

  return step && typeof step !== 'string' && step.action === 'open_app'
    ? ((await target(step.app)) ?? 'other')
    : step
}

/** `session` names who and where: when it changes, or is null, everything is forgotten. */
export function createRecorder(session: () => string | null, now: () => number = Date.now) {
  let entries: Entry[] = []
  let owner: string | null = null

  function current() {
    const next = session()

    if (next !== owner) entries = []
    owner = next
    entries = entries.filter(({ at }) => now() - at < KEPT_MS)

    return next
  }

  function add(turnId: string, items: Done[]) {
    if (current() && items.length) entries.push({ turnId, items, at: now() })
  }

  return {
    add,
    forget() {
      entries = []
    },
    /** A job of the step engine is over. */
    job(turnId: string, steps: readonly WorkStep[], reports: readonly StepReport[]) {
      if (turnId.startsWith(SAVED_TURN)) return
      add(
        turnId,
        reports.flatMap(({ index, status, reason, askedName }): Done[] => {
          const step = steps[index]

          // At these the person does the step by hand and the work goes on: it is part of it.
          if (status === 'failed' && reason === 'locked') return ['secret']
          if (status === 'failed') return reason === 'protected_app' ? ['other'] : []
          if (status === 'cancelled' || status === 'uncertain')
            return [step.ends ? 'ends' : 'other']

          return [askedName ? 'other' : toSaved(step)]
        }),
      )
    },
    /** Something acted outside the step engine, so what is recorded would be only a part. */
    outside(turnId = 'outside') {
      add(turnId, ['other'])
    },
    now(): { steps: SavedStep[] } | { why: Unsavable } | null {
      if (!current() || !entries.length) return null
      let from = entries.length - 1

      while (
        from > 0 &&
        (entries[from].turnId === entries[from - 1].turnId ||
          entries[from].at - entries[from - 1].at <= CHAIN_MS)
      )
        from--
      const items = entries.slice(from).flatMap((entry) => entry.items)
      const steps = items.filter((item): item is SavedStep => typeof item !== 'string')
      const why = items.find((item) => typeof item === 'string') ?? unsavable(steps)

      return why ? { why } : { steps }
    },
  }
}

export type SkybergaRecorder = ReturnType<typeof createRecorder>
