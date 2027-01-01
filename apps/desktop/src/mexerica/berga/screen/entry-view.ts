import { t } from '../../../i18n/index.ts'
import { partStatusOf } from '../../delegation-card/delegation.ts'
import { pauseLabel, requestStatusLabel, statusLabel, stepReason } from '../labels.ts'
import { hasUsageHold } from '../request-status.ts'
import { requestPaused, stepProgress } from '../tower-model.ts'

import type { BergaRequest } from '../contract.ts'
import type { Entry } from './sections.ts'

/** Why a request stopped, when something says so. */
function requestWhy(request: BergaRequest, names: ReadonlyMap<string, string>): string | undefined {
  if (hasUsageHold(request)) return t('Usage limit reached')
  for (const step of request.steps) {
    const stopped =
      step.ceiling || step.until?.end || ['failed', 'blocked', 'stopped'].includes(step.status)
    const reason = stopped ? stepReason(step, names.get(step.botId)) : undefined

    if (reason) return reason
  }

  return requestPaused(request) ? (pauseLabel(request) ?? undefined) : undefined
}

/**
 * What a row says. The percentage comes only from a request's own steps: a single job has none,
 * so it says its state in words.
 */
export function entryView({ request, row }: Entry, names: ReadonlyMap<string, string>) {
  if (row)
    return {
      title: row.title || t('Untitled'),
      who: row.botName ?? (row.botId && names.get(row.botId)) ?? t('Task'),
      botId: row.botId,
      progress: row.live === 'working' ? t('Running') : statusLabel(row.live),
      why: undefined,
    }

  const bots = [...new Set(request.steps.map((step) => step.botId).filter(Boolean))]
  const [botId] = bots
  const name = (botId && names.get(botId)) || t('Task')
  const { done, total } = stepProgress(request)

  return {
    title: request.title || t('Untitled'),
    who: bots.length > 1 ? t('{name} and {n} more', { name, n: bots.length - 1 }) : name,
    botId,
    progress: total ? `${String(Math.round((done / total) * 100))}%` : requestStatusLabel(request),
    why: requestWhy(request, names),
  }
}

/** The conversation of the step that needs the person, else the one moving, else the latest. */
export function stepConversation({ steps, originSessionId }: BergaRequest): string {
  const opened = steps.filter((step) => step.sessionId)
  const current =
    opened.find((step) => partStatusOf(step) === 'waiting') ??
    opened.find((step) => partStatusOf(step) === 'running') ??
    opened.at(-1)

  return current?.sessionId ?? originSessionId
}
