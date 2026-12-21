import { t } from '../../i18n/index.ts'
import { usdText } from '../voice/cost.ts'

import type { TeamStatusSummary } from './statusSummary'

export type StatusEnv = {
  now: Date
  locale: string
  zone: string
  time: (at: Date) => string
}

export type StatusText = { lines: string[]; seal: string }

const dayKey = (at: Date, zone: string, locale: string) =>
  new Intl.DateTimeFormat(locale, {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(at)

// A language the runtime cannot list in (Guarani) would get an English "and"; at most two
// facts share a line, so the translated pair covers it.
function joined(parts: string[], locale: string): string {
  if (Intl.ListFormat.supportedLocalesOf(locale).length || parts.length !== 2)
    return new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' }).format(parts)

  return t('{first} and {second}|list', { first: parts[0], second: parts[1] })
}

function nowParts(
  { runningNow = 0, questionsWaitingForYou = 0 }: TeamStatusSummary['facts'],
  locale: string,
) {
  const parts: string[] = []

  if (runningNow > 0)
    parts.push(
      runningNow === 1
        ? t('1 conversation in progress')
        : t('{count} conversations in progress', { count: runningNow }),
    )
  if (questionsWaitingForYou > 0)
    parts.push(
      questionsWaitingForYou === 1
        ? t('1 question waiting for you')
        : t('{count} questions waiting for you', { count: questionsWaitingForYou }),
    )

  return parts.length ? t('{facts}.|sentence', { facts: joined(parts, locale) }) : null
}

function weekParts({ tasksDone = 0, spentUsd = 0 }: TeamStatusSummary['facts'], locale: string) {
  const parts: string[] = []

  if (tasksDone > 0)
    parts.push(tasksDone === 1 ? t('1 task done') : t('{count} tasks done', { count: tasksDone }))
  if (spentUsd > 0) parts.push(t('{amount} spent on AI', { amount: usdText(spentUsd, locale) }))

  return parts.length ? t('Last 7 days: {facts}.', { facts: joined(parts, locale) }) : null
}

function sealText(summary: TeamStatusSummary, env: StatusEnv): string {
  const asOf = new Date(summary.asOf)

  if (dayKey(asOf, env.zone, env.locale) === dayKey(env.now, env.zone, env.locale))
    return t('Updated at {time} · counts only what you can see', { time: env.time(asOf) })

  const date = new Intl.DateTimeFormat(env.locale, {
    timeZone: env.zone,
    day: 'numeric',
    month: 'short',
  }).format(asOf)

  return t('Updated {date} at {time} · counts only what you can see', {
    date,
    time: env.time(asOf),
  })
}

/**
 * The status sentence for the Stats screen. The numbers come from the server as they are; this
 * only picks the words. Returns `null` when nothing is known, so nothing is shown.
 */
export function statusText(summary: TeamStatusSummary, env: StatusEnv): StatusText | null {
  const now = nowParts(summary.facts, env.locale)
  const week = weekParts(summary.facts, env.locale)
  const { runningNow, questionsWaitingForYou } = summary.facts
  const quietKnown = runningNow === 0 && questionsWaitingForYou === 0
  const lines = [now, week].filter((line): line is string => line !== null)

  if (!lines.length && quietKnown)
    lines.push(t('Nothing in progress and no questions waiting for you.'))
  if (!lines.length) return null

  return { lines, seal: sealText(summary, env) }
}
