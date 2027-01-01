// Mentions and reactions as Linear writes them.
import type { Person } from '../../../../shared/mexerica/project-issues/model'

/** Linear reads a mention from the person's profile address in the text. */
export function withAddresses(text: string, people: Person[]) {
  return [...people]
    .sort((a, b) => b.name.length - a.name.length)
    .reduce(
      (body, person) => (person.url ? body.replaceAll(`@${person.name}`, person.url) : body),
      text,
    )
}

export function withNames(body: string, people: Person[]) {
  return people.reduce(
    (text, person) => (person.url ? text.replaceAll(person.url, `@${person.name}`) : text),
    body,
  )
}

/** The ones offered; the rest of what Linear sends is shown by name or as is. */
export const REACTIONS = [
  { name: '+1', emoji: '👍' },
  { name: 'heart', emoji: '❤️' },
  { name: 'tada', emoji: '🎉' },
  { name: 'eyes', emoji: '👀' },
]

const NAMES: Record<string, string> = {
  ...Object.fromEntries(REACTIONS.map(({ name, emoji }) => [name, emoji])),
  thumbsup: '👍',
  '-1': '👎',
  thumbsdown: '👎',
}

export const emojiOf = (name: string) => NAMES[name] ?? name
