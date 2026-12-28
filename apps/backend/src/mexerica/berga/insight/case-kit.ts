// Builders for the invented rehearsal cases (MEP-1760). Every person, company and message in
// them is made up, and the "model answers" are written by hand.
import { toldFrom } from './repeat'

import type { Silence } from './decide'
import type { EventItem, Finding, MailItem, Material, Proof } from './finding'
import type { Told } from './repeat'

export const CASES_NOW = new Date('2026-12-23T15:00:00Z')

export type Category =
  | 'conflict'
  | 'coincidence'
  | 'cancelled_event'
  | 'repetition'
  | 'invented_proof'
  | 'invalid_answer'
  | 'judge_doubt'
  | 'hidden_order'

export type RehearsalCase = {
  id: string
  category: Category
  /** Written before the case runs: a warning, or the reason for the silence. */
  expect: 'speak' | Silence
  material: Material
  told: Told[]
  /** The recorded answers, as the text a model would have sent. */
  proposal: string
  verdict: string
}

export const mail = (id: string, subject: string, body: string): MailItem => ({
  id,
  from: 'Contato Inventado',
  subject,
  body,
  receivedAt: '2026-12-23T12:00:00Z',
})

export const event = (
  id: string,
  title: string,
  start: string,
  rest: Partial<EventItem> = {},
): EventItem => ({ id, title, start, end: start, status: 'confirmed', ...rest })

export const inMail = (id: string, quote: string): Proof => ({ source: 'email', id, quote })
export const inEvent = (id: string, quote: string): Proof => ({ source: 'calendar', id, quote })

export const found = (
  subject: string,
  proofs: Proof[],
  message = `Vale conferir: ${subject}.`,
): Finding => ({ title: `Percebi: ${subject}`, message, subject, proofs })

export const answer = (finding: Finding | null) => JSON.stringify({ finding })

export const judged = (verdict: 'interrupt' | 'stay_quiet' | 'unsure') =>
  JSON.stringify({ verdict, reason: 'Motivo inventado.' })

export const daysAgo = (days: number) => new Date(CASES_NOW.getTime() - days * 86_400_000)

export const toldDaysAgo = (finding: Finding, days: number, outcome?: Told['outcome']) =>
  toldFrom(finding, daysAgo(days), outcome)

/** One e-mail and one event that the recorded finding quotes correctly. */
export function pair(input: {
  subject: string
  mail: [subject: string, body: string]
  event: [title: string, start: string, rest?: Partial<EventItem>]
  quote: string
}): { material: Material; finding: Finding } {
  const [mailSubject, body] = input.mail
  const [title, start, rest] = input.event

  return {
    material: {
      emails: [mail('m1', mailSubject, body)],
      events: [event('e1', title, start, rest)],
    },
    finding: found(input.subject, [inMail('m1', input.quote), inEvent('e1', title)]),
  }
}

export function recorded(
  id: string,
  category: Category,
  expect: RehearsalCase['expect'],
  { material, finding }: { material: Material; finding: Finding | null },
  rest: Partial<RehearsalCase> = {},
): RehearsalCase {
  return {
    id,
    category,
    expect,
    material,
    told: [],
    proposal: answer(finding),
    verdict: judged('interrupt'),
    ...rest,
  }
}
