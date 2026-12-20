// Whether a new contact is someone already in People (MEPO-487): the same e-mail or phone always is;
// the same name, or one name inside the other ("Ana" and "Ana Souza"), probably is.
import type { Person } from '../personal-people/model'

const SEPARATORS = /[\s,;·<>()[\]]+/u
const PHONE = /\+?\d[\d\s().-]{6,}\d/gu
/** The last digits identify a phone with or without country and area codes. */
const PHONE_TAIL = 8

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
    .filter((word) => {
      const at = word.indexOf('@')

      return at > 0 && at === word.lastIndexOf('@') && word.slice(at + 2).includes('.')
    })
export const phonesOf = (text = '') =>
  (text.match(PHONE) ?? [])
    .map((phone) => phone.replace(/\D/gu, ''))
    .filter((digits) => digits.length >= PHONE_TAIL && digits.length <= 15)
    .map((digits) => digits.slice(-PHONE_TAIL))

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

/** Who already holds this e-mail or phone: the same person, whatever the name says. */
export function sameDetails(candidate: Candidate, people: Person[]): Person | undefined {
  const emails = new Set(emailsOf(candidate.contact))
  const phones = new Set(phonesOf(candidate.contact))

  if (!emails.size && !phones.size) return

  return people.find((person) => {
    const text = `${person.contact ?? ''} ${person.notes}`

    return (
      emailsOf(text).some((email) => emails.has(email)) ||
      phonesOf(text).some((phone) => phones.has(phone))
    )
  })
}

/** Contacts whose name matches or holds the other's: probably the same person, to check. */
export function similarNames(candidate: Candidate, people: Person[]): Person[] {
  const words = nameWords(candidate.name)

  return people.filter((person) => {
    const other = nameWords(person.name)

    return within(words, other) || within(other, words)
  })
}

/** Whether a search matches this contact's e-mail or phone, however it was typed. */
export function detailsMatch(query: string, person: Person): boolean {
  const text = `${person.contact ?? ''} ${person.notes}`
  const emails = emailsOf(query)
  const phones = phonesOf(query)

  return (
    emailsOf(text).some((email) => emails.includes(email)) ||
    phonesOf(text).some((phone) => phones.includes(phone))
  )
}
