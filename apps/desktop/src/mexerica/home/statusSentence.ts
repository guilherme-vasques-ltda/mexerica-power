import { t } from '../../i18n/index.ts'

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

function questionsLine({ questionsWaitingForYou = 0 }: TeamStatusSummary['facts']) {
  if (questionsWaitingForYou <= 0) return null
  const waiting =
    questionsWaitingForYou === 1
      ? t('1 question waiting for you')
      : t('{count} questions waiting for you', { count: questionsWaitingForYou })

  return t('Now: {facts}.', { facts: waiting })
}

function weekLine({ tasksDone = 0 }: TeamStatusSummary['facts']) {
  if (tasksDone <= 0) return null
  const done = tasksDone === 1 ? t('1 task done') : t('{count} tasks done', { count: tasksDone })

  return t('Last 7 days: {facts}.', { facts: done })
}

function sealText(summary: TeamStatusSummary, env: StatusEnv): string {
  const asOf = new Date(summary.asOf)

  if (dayKey(asOf, env.zone, env.locale) === dayKey(env.now, env.zone, env.locale))
    return t("From this team's conversations you can open · updated at {time}", {
      time: env.time(asOf),
    })

  const date = new Intl.DateTimeFormat(env.locale, {
    timeZone: env.zone,
    day: 'numeric',
    month: 'short',
  }).format(asOf)

  return t("From this team's conversations you can open · updated {date} at {time}", {
    date,
    time: env.time(asOf),
  })
}

/**
 * The status sentence for the Stats screen. The numbers come from the server as they are; this
 * only picks the words. Returns `null` when nothing is known, so nothing is shown.
 */
export function statusText(summary: TeamStatusSummary, env: StatusEnv): StatusText | null {
  const lines = [questionsLine(summary.facts), weekLine(summary.facts)].filter(
    (line): line is string => line !== null,
  )

  if (!lines.length && summary.facts.questionsWaitingForYou === 0)
    lines.push(t('Now: no questions waiting for you.'))
  if (!lines.length) return null

  return { lines, seal: sealText(summary, env) }
}
