// Whether a new contact is someone already in People (MEPO-487): the same e-mail or phone always is;
// the same name, or one name inside the other ("Ana" and "Ana Souza"), probably is.
import { z } from 'zod'

import type { Person } from '../personal-people/model'

const SEPARATORS = /[\s,;·<>()[\]]+/u
const PHONE = /(?<![\p{L}\d@])\+?\d[\d \t().-]{6,}\d(?![\p{L}\d@])/gu
const ADDRESS = z.email()

const trimEnd = (word: string) => {
  let end = word.length

  while (end > 0 && '.:'.includes(word[end - 1]!)) end -= 1

  return word.slice(0, end)
}

/** Words with a name, an @ and a domain with a dot, without the punctuation around them. */
export const emailsOf = (text = '') =>
  text
    .split(SEPARATORS)
    .map((word) => trimEnd(word).toLowerCase())
    .filter((word) => word.includes('@') && ADDRESS.safeParse(word).success)

export const phonesOf = (text = '') =>
  (text.match(PHONE) ?? [])
    .filter((phone) => !/^\d{4}-\d{2}-\d{2}$/u.test(phone))
    .map((phone) => phone.replace(/\D/gu, ''))
    .filter((digits) => digits.length >= 8 && digits.length <= 15)
    .map((digits) => (/^55\d{10,11}$/u.test(digits) ? digits.slice(2) : digits))

// A local number may identify several candidates. Never drop a supplied area code.
function samePhone(a: string, b: string) {
  const [local, full] = a.length < b.length ? [a, b] : [b, a]

  return a === b || (local.length <= 9 && full.length === local.length + 2 && full.endsWith(local))
}

export const nameWords = (name: string) =>
  name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLocaleLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)

const within = (small: string[], large: string[]) =>
  small.length > 0 && small.every((word) => large.includes(word))

type Candidate = { name: string; contact?: string; notes?: string }

export function contactMatcher(input: string) {
  const emails = emailsOf(input)
  const phones = phonesOf(input)

  if (!emails.length && !phones.length) return

  const match = (field?: string) =>
    emailsOf(field).some((email) => emails.includes(email)) ||
    phonesOf(field).some((phone) => phones.some((other) => samePhone(phone, other)))

  return (person: Person) => match(person.contact) || match(person.notes)
}

/** Contacts whose name matches or holds the other's: probably the same person, to check. */
export function similarNames(candidate: Candidate, people: Person[]): Person[] {
  const words = nameWords(candidate.name)

  return people.filter((person) => {
    const other = nameWords(person.name)

    return within(words, other) || within(other, words)
  })
}
