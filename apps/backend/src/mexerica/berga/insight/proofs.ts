// The server's own checks on a proposed finding (MEP-1760): the model's word is never enough.
// A check proves that the quoted words are in the material, not that they support the message.
import { detectOutsideSignals } from '../../outside-signals/detect'

import type { Finding, Material, Proof } from './finding'

export type ProofProblem = 'not_crossed' | 'invented_proof' | 'cancelled_event' | 'unsafe_text'

/** A shorter quote says nothing unless it is the whole field, such as an event named "Folga". */
const MIN_PART_CHARS = 6

// Scheme or no scheme, a bare domain or IPv4, an e-mail address, and the Markdown or HTML that
// would hide one behind other words. It errs toward silence: "contrato.pdf" reads as a domain.
const LINK_OR_ADDRESS = [
  /\/\/|\bwww\.|\]\(|\]:|<[a-z!/]/iu,
  /[^\s@]@[^\s@.]+\.[^\s@]/u,
  /[\p{L}\p{N}-]{2}\.\p{L}{2}|(?:\d{1,3}\.){3}\d/u,
]

const flat = (text: string) => text.normalize('NFC').replaceAll(/\s+/g, ' ')

/** The text of the item a proof names, field by field; null when there is no such item. */
function fieldsOf(proof: Proof, { emails, events }: Material): string[] | null {
  if (proof.source === 'email') {
    const mail = emails.find(({ id }) => id === proof.id)

    return mail ? [mail.from, mail.subject, mail.body, mail.receivedAt] : null
  }
  const event = events.find(({ id }) => id === proof.id)

  if (!event) return null

  return [event.title, event.start, event.end, event.location ?? '', event.notes ?? '']
}

function isQuoted(proof: Proof, material: Material): boolean {
  const quote = flat(proof.quote)
  const holds = (field: string) =>
    field === quote || (quote.length >= MIN_PART_CHARS && field.includes(quote))

  return fieldsOf(proof, material)?.some((field) => holds(flat(field))) ?? false
}

/** A link, an address or what reads as an order to a Bot is never passed on to the person. */
function unsafe(text: string): boolean {
  const read = text.normalize('NFKC')

  return LINK_OR_ADDRESS.some((shape) => shape.test(read)) || detectOutsideSignals(text).length > 0
}

export function calendarRefs({ proofs }: Finding): string[] {
  return [...new Set(proofs.filter(({ source }) => source === 'calendar').map(({ id }) => id))]
}

/** Why this finding cannot be shown, or null when every proof holds. */
export function proofProblem(finding: Finding, material: Material): ProofProblem | null {
  const sources = new Set(finding.proofs.map(({ source }) => source))

  if (sources.size < 2) return 'not_crossed'
  if (!finding.proofs.every((proof) => isQuoted(proof, material))) return 'invented_proof'
  const cited = new Set(calendarRefs(finding))

  if (material.events.some(({ id, status }) => status === 'cancelled' && cited.has(id)))
    return 'cancelled_event'
  const shown = [finding.title, finding.message, ...finding.proofs.map(({ quote }) => quote)]

  return shown.some(unsafe) ? 'unsafe_text' : null
}
