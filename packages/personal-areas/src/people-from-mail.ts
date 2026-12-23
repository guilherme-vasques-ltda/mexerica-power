// Who a person writes to, read from the headers of the messages they sent: who may enter People,
// and who is already there. Pure and local; nothing here keeps or sends anything.
import type { Person } from './people.ts'

type Address = { name: string; address: string }
export type MailHeader = { from: Address[]; to: Address[]; date: string }
export type MailContact = { address: string; name: string; sent: number; last: string }
export type MailSuggestion = MailContact & {
  /** Someone in People who may be the same person: the same name, or one inside the other. */
  maybe?: Person
  /** That person has no contact yet, so the address can fill it. */
  into?: Person
  /** `into` is certain: this same address is already written in their notes. */
  sure: boolean
}

/** The server refuses more. */
export const MAX_PEOPLE = 500
const MAX_NAME = 120
const ROBOTS = [
  'noreply',
  'donotreply',
  'naoresponda',
  'naoresponder',
  'noresponder',
  'neresponda',
  'mailerdaemon',
  'postmaster',
  'bounce',
  'unsubscribe',
]
const GROUPS = ['googlegroups.com', 'groups.io']

/** An address no person answers: an automatic sender, a list, or a one-time reply address. */
export function isAutomatic(address: string): boolean {
  const [local = '', domain = ''] = address.toLowerCase().split('@')
  const plain = local.replaceAll(/[._-]/gu, '')

  return (
    ROBOTS.some((word) => plain.startsWith(word)) ||
    local.startsWith('reply+') ||
    local.endsWith('-request') ||
    /^[a-f\d-]{20,}$/u.test(local) ||
    GROUPS.includes(domain) ||
    /^lists?\./u.test(domain)
  )
}

/** One mailbox written two ways: "ana+loja@…" reaches "ana@…". */
const mailbox = (address: string) => address.toLowerCase().replace(/\+[^@]*@/u, '@')

const nameOf = ({ name, address }: Address) => {
  const clean = name.replaceAll(/\s+/gu, ' ').trim().slice(0, MAX_NAME)

  return clean.toLowerCase() === address.toLowerCase() ? '' : clean
}

/** Adds the people these sent messages went to; each message counts once for each of them. */
export function addRecipients(
  found: Map<string, MailContact>,
  messages: readonly MailHeader[],
  own: readonly string[],
): void {
  const mine = new Set(own.map(mailbox))

  for (const { to, date } of messages) {
    const people = new Map<string, string>()

    for (const person of to) {
      const address = person.address.toLowerCase()

      people.set(address, people.get(address) || nameOf(person))
    }
    for (const [address, name] of people) {
      if (!address.includes('@') || mine.has(mailbox(address)) || isAutomatic(address)) continue
      const known = found.get(address)

      found.set(address, {
        address,
        name: known?.name || name,
        sent: (known?.sent ?? 0) + 1,
        last: known && known.last > date ? known.last : date,
      })
    }
  }
}

export const nameless = (found: ReadonlyMap<string, MailContact>): boolean =>
  [...found.values()].some(({ name }) => !name)

/** Received messages only name people already found; they never add one. */
export function addNames(found: Map<string, MailContact>, messages: readonly MailHeader[]): void {
  for (const { from } of messages)
    for (const sender of from) {
      const address = sender.address.toLowerCase()
      const known = found.get(address)

      if (known && !known.name) found.set(address, { ...known, name: nameOf(sender) })
    }
}

const nameWords = (name: string) =>
  name
    .normalize('NFD')
    .replaceAll(/\p{M}/gu, '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)

const within = (small: string[], large: string[]) =>
  small.length > 0 && small.every((word) => large.includes(word))

function sameName(a: string, b: string): boolean {
  const one = nameWords(a)
  const other = nameWords(b)

  return within(one, other) || within(other, one)
}

const holds = (text: string, address: string) =>
  text
    .toLowerCase()
    .split(/[\s,;:·<>()[\]"']+/u)
    .some((word) => word === address || word === `${address}.`)

/**
 * The people to offer, most written to first, and how many are in People already. The same address
 * is the same person; a name alone never is, so it only goes along as a doubt to settle.
 */
export function suggestPeople(
  found: Iterable<MailContact>,
  people: readonly Person[],
): { suggestions: MailSuggestion[]; known: number } {
  const suggestions: MailSuggestion[] = []
  const taken = new Set<string>()
  let known = 0

  for (const contact of [...found].toSorted(
    (a, b) => b.sent - a.sent || b.last.localeCompare(a.last),
  )) {
    const same = people.find((person) =>
      holds(`${person.contact ?? ''} ${person.notes}`, contact.address),
    )

    if (same?.contact?.trim() || (same && taken.has(same.id))) {
      known += 1
      continue
    }
    const maybe = same ?? people.find((person) => sameName(contact.name, person.name))
    const into = maybe && !maybe.contact?.trim() && !taken.has(maybe.id) ? maybe : undefined

    if (into) taken.add(into.id)
    suggestions.push({
      ...contact,
      name: contact.name || contact.address.slice(0, contact.address.indexOf('@')),
      ...(maybe ? { maybe } : {}),
      ...(into ? { into } : {}),
      sure: same !== undefined,
    })
  }

  return { suggestions, known }
}
