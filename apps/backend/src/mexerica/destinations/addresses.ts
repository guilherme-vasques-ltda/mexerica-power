// Reads the addresses in a call and in what the Agent read. An address on its own in a field (a
// sender, a guest, a contact) is told apart from one written inside a text.
import { parsedJson } from '@/mexerica/outside-signals/tool-result'

type Fields = Record<string, unknown>
export type FoundAddress = { address: string; names: string[]; field: boolean }

const IBAN = /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,4})?\b/gu
const MAX_DEPTH = 10
const MAX_FIELD_CHARS = 20_000
const MAX_TEXT_CHARS = 2 * 1024 * 1024
/** Fields that carry what someone wrote, even when it is only an address. */
const WRITTEN = /body|text|snippet|subject|description|comment|note|summary|content|html/iu

/** Fields of a call that hold a message or a title: an address inside one is not where it goes. */
const SAID =
  /^(?:message|msg|title|name|caption|markdown|prompt|instructions?|reason|location|agenda)$/iu

const MAILBOX = /[\p{L}\p{N}.!#$%&'*+/=?^_`{|}~-]/u
const DOMAIN = /[\p{L}\p{N}.-]/u
const MARKUP = /[*_~`']/u
const MAX_MARKUP = 8
const MAX_MAILBOX = 64
const MAX_DOMAIN = 255

function trimBalancedMarkup(text: string, start: number, at: number, end: number) {
  let length = 0

  while (length < MAX_MARKUP && start + length < at && MARKUP.test(text[start + length] ?? ''))
    length++
  for (; length > 0; length--) {
    let matched = 0

    while (matched < length && text[start + matched] === text[end + length - matched - 1]) matched++
    if (matched === length) return start + length
  }

  return start
}

/** The e-mail address around the `@` at this place, or undefined when there is none. */
function mailAt(text: string, at: number, prose = true): string | undefined {
  const scanLimit = prose ? MAX_MAILBOX + MAX_MARKUP : MAX_MAILBOX
  let start = at
  let end = at + 1

  while (at - start < scanLimit && MAILBOX.test(text[start - 1] ?? '')) start--
  while (end - at <= MAX_DOMAIN && DOMAIN.test(text[end] ?? '')) end++
  if (MAILBOX.test(text[start - 1] ?? '') || DOMAIN.test(text[end] ?? '')) return undefined
  while (start < at && text[start] === '.') start++
  while (end > at && (text[end - 1] === '.' || text[end - 1] === '-')) end--
  if (prose) start = trimBalancedMarkup(text, start, at, end)
  const domain = text.slice(at + 1, end)

  return start < at && at - start <= MAX_MAILBOX && domain.includes('.') && !domain.includes('..')
    ? text.slice(start, end).toLowerCase()
    : undefined
}

function mailsIn(text: string): string[] {
  const found: string[] = []

  for (let at = text.indexOf('@'); at !== -1; at = text.indexOf('@', at + 1)) {
    const mail = mailAt(text, at)

    if (mail) found.push(mail)
  }

  return found
}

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

const NAMED: Record<string, string> = {
  commat: '@',
  period: '.',
  nbsp: ' ',
  shy: '',
  lowbar: '_',
  hyphen: '-',
}

/** The text as a reader sees it: no tags, no invisible marks, entities and %40 decoded. */
function plain(text: string): string {
  return text
    .slice(0, MAX_TEXT_CHARS)
    .replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z]{3,8}));?/giu, (all, dec, hex, name) => {
      if (name) return NAMED[String(name).toLowerCase()] ?? all
      const code = dec ? Number(dec) : parseInt(hex, 16)

      return code <= 0x10ffff ? String.fromCodePoint(code) : all
    })
    .replace(/&amp;/giu, '&')
    .replace(/%40/gu, '@')
    .replace(/%2e/giu, '.')
    .normalize('NFKC')
    .replace(/[\p{Cf}\u034f]/gu, '')
}

const TAG = /<!--[^>]{0,500}>|<\/?[a-z][a-z\d]{0,15}(?:\s[^<>@]{0,500})?>/giu
const ADDRESS_URL = /\b(?:https?:\/\/|mailto:)[^\s<>"']+/giu
const MAILTO_HEADER = /[?&](?:amp;)?[a-z][a-z\d_-]*=/giu

function splitAddressUrl(url: string): string {
  if (!/^mailto:/iu.test(url)) return url.replace(/[!/=]/gu, ' ')
  const query = url.indexOf('?')

  return query < 0 ? url : url.slice(0, query) + url.slice(query).replace(MAILTO_HEADER, ' ')
}

/** Every address written anywhere in a text. */
export function addressesInText(text: string): string[] {
  const seen = plain(text)
  // Separate web paths and mailto header names without splitting the mailbox of a mailto link.
  const read = `${seen}\n${seen.includes('<') ? seen.replace(TAG, '') : ''}`.replace(
    ADDRESS_URL,
    splitAddressUrl,
  )

  return [
    ...new Set([...mailsIn(read), ...(read.match(IBAN) ?? []).filter(validIban).map(compact)]),
  ]
}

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
function oneAddress(part: string): { address: string; name?: string } | undefined {
  const text = part.trim().replace(/^mailto:/iu, '')
  const open = text.endsWith('>') ? text.lastIndexOf('<') : -1
  const mail = (open === -1 ? text : text.slice(open + 1, -1)).trim()
  const name = open === -1 ? '' : text.slice(0, open).replaceAll('"', '').trim()

  if (mailAt(mail, mail.indexOf('@'), false) !== mail.toLowerCase()) return undefined

  return { address: mail.toLowerCase(), ...(name ? { name } : {}) }
}

/** The addresses of a value that holds nothing else, such as `Ana <ana@acme.test>, rui@acme.test`. */
function wholeAddresses(value: string): { address: string; name?: string }[] {
  if (value.length > MAX_FIELD_CHARS) return []
  const code = compact(value.trim())

  if (/^[A-Z]{2}\d{2}[A-Z0-9]+$/u.test(code) && validIban(code)) return [{ address: code }]
  if (!value.includes('@')) return []
  const parts = listed(value).filter((part) => part.includes('@'))
  const found = parts.flatMap((part) => oneAddress(part) ?? [])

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
    for (const { address } of wholeAddresses(text)) found.add(address)
    if (WRITTEN.test(key) || SAID.test(key)) return
    for (const address of addressesInText(text.replace(/ {0,5}@ {0,5}/gu, '@'))) found.add(address)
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
    // In a mail header, `name` is the header's own.
    const beside =
      key === 'value'
        ? undefined
        : NAME_KEYS.map((name) => near[name]).find((name) => typeof name === 'string')

    for (const { address, name } of whole)
      add(address, true, name ?? (beside as string | undefined))
    if (whole.length === 0) for (const address of addressesInText(text)) add(address, false)
  })

  return [...found.values()]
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
