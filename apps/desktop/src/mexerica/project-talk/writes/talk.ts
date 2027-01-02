// What of the conversation the confirmation needs.
import type { Talk } from '../../../../shared/mexerica/project-talk'

/** This person's messages whose answers are all over, and at least one arrived. */
export function overRequests(talk: Pick<Talk, 'runs'>) {
  const states = new Map<string, string[]>()

  for (const run of talk.runs)
    states.set(run.messageId, [...(states.get(run.messageId) ?? []), run.state])

  return [...states]
    .filter(([, all]) => all.includes('done') && !all.includes('running'))
    .map(([id]) => id)
    .sort((a, b) => a.localeCompare(b))
}

export function firstSentence(text = '') {
  const line = text
    .split('\n')
    .map((one) => one.replace(/^[#>\s-]+/u, '').replace(/[*_`]/gu, ''))
    .find(Boolean)

  return (line?.match(/^.*?[.!?。۔](?=\s|$)/u)?.[0] ?? line ?? '').slice(0, 240)
}
