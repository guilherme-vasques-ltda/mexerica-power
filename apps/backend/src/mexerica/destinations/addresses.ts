// Reads the addresses in a call and in what the Agent read. An address on its own in a field (a
// sender, a guest, a contact) is told apart from one written inside a text.
import { parsedJson } from '@/mexerica/outside-signals/tool-result'

type Fields = Record<string, unknown>
export type FoundAddress = { address: string; names: string[]; field: boolean }

const EMAIL = /[\p{L}\p{N}._%+'-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu
const IBAN = /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,4})?\b/gu
const ONE = /^\s*(?:"?([^"<>@,;]*)"?\s*<\s*([^\s<>,;]+@[^\s<>,;]+)\s*>|([^\s<>,;]+@[^\s<>,;]+))\s*$/u
const MAX_DEPTH = 10
const MAX_FIELD_CHARS = 20_000
const MAX_TEXT_CHARS = 2 * 1024 * 1024
/** Fields that carry what someone wrote, even when it is only an address. */
const WRITTEN = /body|text|snippet|subject|description|comment|note|summary|content|html/iu

const normal = (address: string) => address.toLowerCase().replace(/^['.]+|['.]+$/gu, '')
const compact = (iban: string) => iban.replace(/ /gu, '')

/** The check digits of an IBAN, so an ordinary code is not taken for an account. */
function validIban(iban: string): boolean {
  const code = compact(iban)

  if (code.length < 15 || code.length > 34) return false
  let rest = 0

  for (const char of code.slice(4) + code.slice(0, 4))
    for (const digit of parseInt(char, 36).toString()) rest = (rest * 10 + Number(digit)) % 97

  return rest === 1
}

/** Every address written anywhere in a text. */
export function addressesInText(text: string): string[] {
  const read = text.slice(0, MAX_TEXT_CHARS)

  return [
    ...new Set([
      ...(read.match(EMAIL) ?? []).map(normal),
      ...(read.match(IBAN) ?? []).filter(validIban).map(compact),
    ]),
  ]
}

/** The addresses of a value that holds nothing else, such as `Ana <ana@acme.test>, rui@acme.test`. */
function wholeAddresses(value: string): { address: string; name?: string }[] {
  if (value.length > MAX_FIELD_CHARS) return []
  if (validIban(value.trim()) && compact(value.trim()).match(/^[A-Z]{2}\d{2}[A-Z0-9]+$/u))
    return [{ address: compact(value.trim()) }]
  if (!value.includes('@')) return []
  const found: { address: string; name?: string }[] = []

  for (const part of value.split(/[,;](?=(?:[^"]*"[^"]*")*[^"]*$)/u)) {
    if (!part.trim()) continue
    const match = ONE.exec(part)
    const address = match?.[2] ?? match?.[3]

    // A comma inside an unquoted name splits it: what has no address is part of the next name.
    if (!address) {
      if (part.includes('@')) return []
      continue
    }
    found.push({
      address: normal(address.replace(/^mailto:/iu, '')),
      ...(match?.[1]?.trim() ? { name: match[1].trim() } : {}),
    })
  }

  return found
}

function walk(value: unknown, visit: (text: string, key: string, near: Fields) => void) {
  const step = (one: unknown, key: string, near: Fields, depth: number) => {
    if (depth > MAX_DEPTH) return
    if (typeof one === 'string') {
      const inner = parsedJson(one)

      if (inner === undefined) visit(one, key, near)
      else step(inner, '', {}, depth + 1)
    } else if (Array.isArray(one)) for (const item of one) step(item, key, near, depth + 1)
    else if (one && typeof one === 'object')
      for (const [name, item] of Object.entries(one)) step(item, name, one as Fields, depth + 1)
  }

  step(value, '', {}, 0)
}

/** Where a call would send, share or pay: only values that are an address and nothing else. */
export function destinationsOf(args: unknown): string[] {
  const found = new Set<string>()

  walk(args, (text, key) => {
    if (/^(?:from|sender|user_?id|query|q)$/iu.test(key)) return
    for (const { address } of wholeAddresses(text)) found.add(address)
  })

  return [...found]
}

const NAME_KEYS = ['name', 'displayName', 'display_name', 'fullName', 'full_name']

/** The addresses in what the Agent read, with the names beside them. */
export function addressesRead(value: unknown, prose = false): FoundAddress[] {
  const found = new Map<string, FoundAddress>()

  const add = (address: string, field: boolean, name?: string) => {
    const known = found.get(address) ?? { address, names: [], field: false }

    if (field) known.field = true
    if (field && name && !known.names.includes(name)) known.names.push(name)
    found.set(address, known)
  }

  walk(value, (text, key, near) => {
    const whole = prose || WRITTEN.test(key) ? [] : wholeAddresses(text)
    const beside = NAME_KEYS.map((name) => near[name]).find((name) => typeof name === 'string')

    for (const { address, name } of whole) add(address, true, name ?? (beside as string | undefined))
    if (whole.length === 0) for (const address of addressesInText(text)) add(address, false)
  })

  return [...found.values()]
}

const READS = /^(?:get|list|search|find|fetch|read|query|lookup|check|validate|delete|remove)$/u
const SENDS =
  /^(?:send|share|sharing|invite|forward|reply|draft|event|permission|permissions|member|attendee|attendees|guest|pay|payment|payout|transfer|message|post)$/u

const words = (tool: string) =>
  tool
    .replace(/([a-z\d])([A-Z])/gu, '$1_$2')
    .toLowerCase()
    .split(/[^a-z\d]+/u)
    .filter(Boolean)

/** Whether a tool puts something in someone else's hands, by its name. */
export function sendsOut(tool: string): boolean {
  const parts = words(tool)

  return parts.some((word) => SENDS.test(word)) && !parts.slice(0, 3).some((w) => READS.test(w))
}

/** A reply, or a change to an event its guests are already in. */
export function continues(tool: string, args: Record<string, unknown>): boolean {
  const parts = words(tool)

  return (
    parts.includes('reply') ||
    ['thread_id', 'threadId', 'in_reply_to', 'inReplyTo'].some((key) => Boolean(args[key])) ||
    (parts.includes('event') && parts.some((word) => word === 'update' || word === 'patch'))
  )
}

const folded = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
const tokens = (text: string) => folded(text).match(/[\p{L}\p{N}]{3,}/gu) ?? []

/** Whether the person called this address by a name: its owner's, or the one before the @. */
export function calledByName(typed: string, { address, names }: Omit<FoundAddress, 'field'>) {
  const said = new Set(tokens(typed))

  return tokens([address.split('@')[0] ?? '', ...names].join(' ')).some((word) => said.has(word))
}
