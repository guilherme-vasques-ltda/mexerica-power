// One-time checks (MEP-1554): the result as its owner reads it, in their language. The page's address
// stays out (only its host is named) because it can carry a key, and the start of the answer is
// written only where nobody else can read it.
import { stripInvisibleChars } from '@/mexerica/invisible-chars'
import { fillTemplate, pushTemplate } from '@/mexerica/push-copy'

import type { ScheduledCheck } from './store'

function outcomeOf(
  row: ScheduledCheck,
  say: (name: string, vars?: Record<string, string>) => string,
) {
  if (row.status === 'expired') return say('checkExpired')
  if (row.status === 'uncertain') return say('checkUncertain')
  if (row.status !== 'done' || !row.result) return say('checkRefused')
  const { outcome, reason, statusCode } = row.result

  if (outcome === 'error') return say('checkFailed')
  if (row.gate.kind !== 'http') return say(outcome === 'match' ? 'checkMet' : 'checkNotMet')
  const vars = {
    host: new URL(row.gate.url).host,
    status: String(statusCode ?? ''),
    expected: String(row.gate.expectStatus ?? 200),
  }

  if (outcome === 'match') return say('checkMatch', vars)

  return say(reason === 'body_mismatch' ? 'checkNoText' : 'checkOtherStatus', vars)
}

/** Outside text as a code block it cannot close, so nothing in it is rendered or loaded. */
function quoted(text: string): string {
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map((run) => run[0].length))
  const fence = '`'.repeat(longest + 1)

  return `${fence}text\n${text}\n${fence}`
}

export function resultText(row: ScheduledCheck, language: string | null, ownerAlone: boolean) {
  const say = (name: string, vars: Record<string, string> = {}) =>
    fillTemplate(pushTemplate(language, name), vars)
  const title = say('checkTitle', { label: row.label })
  const outcome = outcomeOf(row, say)
  const excerpt = stripInvisibleChars(row.result?.excerpt ?? '').trim()
  const answer = !excerpt
    ? []
    : ownerAlone
      ? [`${say('checkAnswer')}\n\n${quoted(excerpt)}`]
      : [say('checkAnswerHidden')]

  return { title, outcome, message: [title, outcome, ...answer].join('\n\n') }
}
