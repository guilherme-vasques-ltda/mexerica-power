const LEGACY_MAILBOX = /[\p{L}\p{N}._%+'-]/u
const MAILBOX = /[\p{L}\p{N}.!#$%&'*+/=?^_`{|}~-]/u
const DOMAIN = /[\p{L}\p{N}.-]/u
const EDGE = /['.-]/u
const MARKUP = /[*_~`']/u
const MAX_MARKUP = 8
const MAX_MAILBOX = 64
const MAX_DOMAIN = 255
const MAX_TEXT_CHARS = 2 * 1024 * 1024
const IBAN = /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,4})?\b/gu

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

export type AddressReading = 'exact' | 'guard'

export function mailAt(
  text: string,
  at: number,
  reading: AddressReading,
  prose: boolean,
): string | undefined {
  const exact = reading === 'exact'
  const mailbox = exact ? MAILBOX : LEGACY_MAILBOX
  const scanLimit = exact && prose ? MAX_MAILBOX + MAX_MARKUP : MAX_MAILBOX
  let start = at
  let end = at + 1

  while (at - start < scanLimit && mailbox.test(text[start - 1] ?? '')) start--
  while (end - at <= MAX_DOMAIN && DOMAIN.test(text[end] ?? '')) end++
  if (exact && (mailbox.test(text[start - 1] ?? '') || DOMAIN.test(text[end] ?? '')))
    return undefined
  while (start < at && (exact ? text[start] === '.' : EDGE.test(text[start] ?? ''))) start++
  while (end > at && EDGE.test(text[end - 1] ?? '')) end--
  if (exact && prose) start = trimBalancedMarkup(text, start, at, end)
  const domain = text.slice(at + 1, end)

  return start < at && at - start <= MAX_MAILBOX && domain.includes('.') && !domain.includes('..')
    ? text.slice(start, end).toLowerCase()
    : undefined
}

export const compact = (iban: string) => iban.replace(/ /gu, '')

/** The check digits of an IBAN, so an ordinary code is not taken for an account. */
export function validIban(iban: string): boolean {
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

/** Only exact matches can establish that a mailbox was written. Guard matches only require review. */
export function addressesInText(text: string, reading: AddressReading = 'exact'): string[] {
  const seen = plain(text)
  let read = `${seen}\n${seen.includes('<') ? seen.replace(TAG, '') : ''}`

  if (reading === 'exact')
    read = read.replace(/&amp;/giu, '&').replace(ADDRESS_URL, splitAddressUrl)
  const found = new Set<string>()

  for (let at = read.indexOf('@'); at !== -1; at = read.indexOf('@', at + 1)) {
    const mail = mailAt(read, at, reading, true)

    if (mail) found.add(mail)
  }
  for (const code of read.match(IBAN) ?? []) if (validIban(code)) found.add(compact(code))

  return [...found]
}
