// Reads the addresses in a call and in what the Agent read. An address on its own in a field (a
// sender, a guest, a contact) is told apart from one written inside a text.
import { parsedJson } from '@/mexerica/outside-signals/tool-result'

import { addressesInText, compact, mailAt, validIban } from './address-text'

import type { AddressReading } from './address-text'

export { addressesInText } from './address-text'

type Fields = Record<string, unknown>
export type FoundAddress = { address: string; names: string[]; field: boolean; guardOnly?: true }

const MAX_DEPTH = 10
const MAX_FIELD_CHARS = 20_000
/** Fields that carry what someone wrote, even when it is only an address. */
const WRITTEN = /body|text|snippet|subject|description|comment|note|summary|content|html/iu

/** Fields of a call that hold a message or a title: an address inside one is not where it goes. */
const SAID =
  /^(?:message|msg|title|name|caption|markdown|prompt|instructions?|reason|location|agenda)$/iu

/** The parts of an address list, leaving a comma inside quotes alone. */
function listed(value: string): string[] {
  const parts: string[] = []
  let part = ''
  let quoted = false

  for (const char of value) {
    if (char === '"') quoted = !quoted
    if (!quoted && (char === ',' || char === ';')) {
      parts.push(part)
      part = ''
    } else part += char
  }

  return [...parts, part]
}

/** One address and nothing else, with the name written before it. */
function oneAddress(
  part: string,
  reading: AddressReading,
): { address: string; name?: string } | undefined {
  const text = part.trim().replace(/^mailto:/iu, '')
  const open = text.endsWith('>') ? text.lastIndexOf('<') : -1
  const mail = (open === -1 ? text : text.slice(open + 1, -1)).trim()
  const name = open === -1 ? '' : text.slice(0, open).replaceAll('"', '').trim()

  if (mailAt(mail, mail.indexOf('@'), reading, false) !== mail.toLowerCase()) return undefined

  return { address: mail.toLowerCase(), ...(name ? { name } : {}) }
}

/** The addresses of a value that holds nothing else, such as `Ana <ana@acme.test>, rui@acme.test`. */
function wholeAddresses(
  value: string,
  reading: AddressReading = 'exact',
): { address: string; name?: string }[] {
  if (value.length > MAX_FIELD_CHARS) return []
  const code = compact(value.trim())

  if (/^[A-Z]{2}\d{2}[A-Z0-9]+$/u.test(code) && validIban(code)) return [{ address: code }]
  if (!value.includes('@')) return []
  const parts = listed(value).filter((part) => part.includes('@'))
  const found = parts.flatMap((part) => oneAddress(part, reading) ?? [])

  return found.length === parts.length ? found : []
}

/** Every text in a value, with the names of the fields that lead to it. */
export function walk(
  value: unknown,
  visit: (text: string, key: string, near: Fields, path: string[]) => void,
) {
  const step = (one: unknown, key: string, near: Fields, path: string[], depth: number) => {
    if (depth > MAX_DEPTH) return
    if (typeof one === 'string') {
      const inner = parsedJson(one)

      if (inner === undefined) visit(one, key, near, path)
      else step(inner, '', {}, path, depth + 1)
    } else if (Array.isArray(one)) for (const item of one) step(item, key, near, path, depth + 1)
    else if (one && typeof one === 'object')
      for (const [name, item] of Object.entries(one))
        step(item, name, one as Fields, [...path, name], depth + 1)
  }

  step(value, '', {}, [], 0)
}

/** Where a call would send, share or pay, however the address is written in its field. */
export function destinationsOf(
  args: unknown,
  goesOut: (path: string[]) => boolean = () => true,
): string[] {
  const found = new Set<string>()

  walk(args, (text, key, _near, path) => {
    if (/^(?:from|sender|user_?id|query|q)$/iu.test(key) || !goesOut(path)) return
    const whole = wholeAddresses(text)

    for (const { address } of whole) found.add(address)
    if (WRITTEN.test(key) || SAID.test(key)) return
    const spaced = text.replace(/ {0,5}@ {0,5}/gu, '@')

    for (const address of addressesInText(spaced)) found.add(address)
    if (whole.length === 0)
      for (const address of addressesInText(spaced, 'guard')) found.add(address)
  })

  return [...found]
}

const NAME_KEYS = ['name', 'displayName', 'display_name', 'fullName', 'full_name']

/** The addresses in what the Agent read, with the names beside them. */
export function addressesRead(value: unknown, prose = false): FoundAddress[] {
  const found = new Map<string, FoundAddress>()
  const guarded = new Set<string>()

  const add = (address: string, field: boolean, name?: string, exact = false) => {
    const known: FoundAddress = found.get(address) ?? {
      address,
      names: [],
      field: false,
      guardOnly: true,
    }

    if (field) known.field = true
    if (field && name && !known.names.includes(name)) known.names.push(name)
    if (exact) delete known.guardOnly
    else guarded.add(address)
    found.set(address, known)
  }

  walk(value, (text, key, near) => {
    const asProse = prose || WRITTEN.test(key)
    const guard = asProse ? [] : wholeAddresses(text, 'guard')
    const exact = asProse ? [] : wholeAddresses(text)
    // In a mail header, `name` is the header's own.
    const beside =
      key === 'value'
        ? undefined
        : NAME_KEYS.map((name) => near[name]).find((name) => typeof name === 'string')

    for (const { address, name } of guard)
      add(address, true, name ?? (beside as string | undefined))
    if (guard.length === 0)
      for (const address of addressesInText(text, 'guard')) add(address, false)
    for (const { address } of exact) add(address, false, undefined, true)
    if (exact.length === 0)
      for (const address of addressesInText(text)) add(address, false, undefined, true)
  })

  return [
    ...[...guarded].flatMap((address) => found.get(address) ?? []),
    ...[...found.values()].filter(({ address }) => !guarded.has(address)),
  ]
}

/** Words anyone types, and mailboxes anyone has: neither says who the person meant. */
const COMMON = new Set(
  (
    'para pra com que por uma dos das nos nas ele ela isso esse essa este esta meu minha seu sua voce voces mais como quando ' +
    'los las una del con este esta ese esa mis sus todo toda todos todas hoje amanha hoy ahora agora favor ' +
    'the and for you your with this that from have can please send mail email emails mensagem message mensaje ' +
    'mande manda mandar envie envia enviar responda responde responder contato contacto contact info suporte soporte support ' +
    'vendas ventas sales financeiro finanzas finance billing equipe equipo team admin noreply reply hello ola oi com www'
  ).split(' '),
)

const folded = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
const tokens = (text: string) => folded(text).match(/[\p{L}\p{N}]{3,}/gu) ?? []

/** Whether the person called this address by a name: its owner's, or the one before the @. */
export function calledByName(typed: string, { address, names }: Omit<FoundAddress, 'field'>) {
  const said = new Set(tokens(typed))

  return tokens([address.split('@')[0] ?? '', ...names].join(' ')).some(
    (word) => said.has(word) && !COMMON.has(word),
  )
}

/** The recipients in the headers of a message written out as MIME. */
export function mimeRecipients(mime: string): string[] {
  const [head = ''] = mime.split(/\r?\n\r?\n/u, 1)

  return head
    .replace(/\r?\n[ \t]+/gu, ' ')
    .split(/\r\n|\r|\n/u)
    .flatMap((line) => /^(?:resent-)?(?:to|cc|bcc)\s*:(.*)$/iu.exec(line)?.[1] ?? [])
}
