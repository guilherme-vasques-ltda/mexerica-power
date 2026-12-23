import { voiceNormalize } from './approval-policy'
import { forCard, masksSecret } from './redact'

/**
 * What waits on the person, read out whole before it can be allowed: what the server will run, from
 * the request's own data and never from the Bot's words about it, in parts a voice can read, and
 * whether the voice really read each one.
 */

/** One value a request runs with, by the name the server knows it by, and whether it is the server's own word. */
export type Field = [name: string, value: string, own?: true]

/** The Bot's own folder on the server, where its commands start: no news to anybody. */
const OWN_FOLDER = '/share/mexerica/agent/'
const inOwnFolder = (path: string) => path.includes(OWN_FOLDER) && !path.split('/').includes('..')

/** What the server says of a value, which the voice may say in the language of the call. */
export const inWords = (text: string) => `[${text}]`

/** Every value of a request, whatever its shape, in its order. */
export function fieldsOf(input: unknown, name = 'input'): Field[] {
  if (input === undefined || input === null) return []
  if (input === '') return [[name, inWords('empty'), true]]
  if (typeof input === 'boolean') return [[name, inWords(input ? 'yes' : 'no'), true]]
  if (Array.isArray(input)) return input.flatMap((item: unknown) => fieldsOf(item, name))
  if (typeof input === 'object')
    return Object.entries(input).flatMap(([key, value]) =>
      key === 'cwd' && inOwnFolder(String(value)) ? [] : fieldsOf(value, key),
    )

  return [[name, String(input as string | number)]]
}

/** What kind of action it is, in one word a tool defines: the voice says it in the call's language, as the title. */
const ACTION_NAME = /^(?:action|kind|method|mode|operation|status|tool|type)$/iu
const ONE_WORD = /^[a-z][a-z_-]{0,30}$/iu

/** An address as a person reads it: without what every one has, and with its codes as the letters they are. */
const readableUrls = (text: string) =>
  text.replace(/\bhttps?:\/\/[^\s"'<>`]+/giu, (url) => {
    const [path = '', ...query] = url.replace(/^https:\/\//iu, '').split('?')

    try {
      return [path, ...query.map((part) => part.replaceAll('+', ' '))]
        .map(decodeURIComponent)
        .join('?')
    } catch {
      return url
    }
  })

/** What the voice is given to read at once, and the words of it that it has to say. */
export type Part = { text: string; judged: string }

/** A part the voice was told to read, until it did or something broke the order of things. */
export type Announcing = {
  cardId: string
  eventId: string
  appended: boolean
  spoke: boolean
  lastSeq: number
  /** What the voice has to read out of it. */
  judged: string
  at: number
  /** The operator's transcript since the provider took the note. */
  words: string
}

/** About half a minute of speech: longer than this, a voice starts to sum up. */
export const PART_CHARS = 450

/** `text` in pieces of at most `size`, cut between words. */
function pieces(text: string, size = PART_CHARS): string[] {
  const out: string[] = []
  let rest = text.replace(/\s+/gu, ' ').trim()

  while (rest.length > size) {
    const space = rest.lastIndexOf(' ', size)
    const at = space > size / 2 ? space : size

    out.push(rest.slice(0, at).trim())
    rest = rest.slice(at).trim()
  }

  return rest ? [...out, rest] : out
}

/** A card's title as plain words: one line, once redacted, without underscores or a tool server's prefix. */
const plainTitle = (title: string) =>
  title
    .replace(/^mcp__[\w-]+?__/u, '')
    .replaceAll('_', ' ')
    .replace(/\s+/gu, ' ')
    .trim()

const isAction = ([name, value]: Field) => ACTION_NAME.test(name) && ONE_WORD.test(value)

/** A field as it is read, redacted with its name, which may be what tells that it is a secret. */
const readable = (field: Field) => {
  const [name, value] = field

  return forCard(`${name}: ${isAction(field) ? value.replaceAll('_', ' ') : readableUrls(value)}`)
}

/** Whether part of it is masked for the voice, which then cannot read it whole. */
export const hidesSecret = async (title: string, fields: Field[]) =>
  (await Promise.all([forCard(title), ...fields.map(readable)])).some(masksSecret)

/**
 * All of it, in order: the title, then each field. A title with fields after it is the server's name
 * for the action, which the voice may translate; alone, or when `titleToo`, it has to be read too.
 */
export async function partsOf(title: string, fields: Field[], titleToo = false): Promise<Part[]> {
  const parts: Part[] = []
  const add = (text: string, judged: string) => {
    const last = parts.at(-1)

    if (last && last.text.length + text.length < PART_CHARS)
      parts[parts.length - 1] = {
        text: `${last.text} ${text}`,
        judged: `${last.judged} ${judged}`.trim(),
      }
    else parts.push({ text, judged })
  }

  for (const text of pieces(plainTitle(await forCard(title))))
    add(text, fields.length === 0 || titleToo ? text : '')
  for (const field of fields) {
    const [name, , own] = field
    const clean = (await readable(field)).slice(name.length + 2)

    for (const [at, text] of pieces(clean).entries())
      add(
        at === 0 ? `${name.replaceAll('_', ' ')}: ${text}` : text,
        own || isAction(field) ? '' : text,
      )
  }

  return parts
}

/** Words as they are heard: runs of letters, and where nothing parts the words, three at a time. */
const spokenWords = (text: string) =>
  (
    voiceNormalize(text)
      .normalize('NFD')
      .replace(/\p{M}+/gu, '')
      .match(/\p{L}+/gu) ?? []
  ).flatMap((word) =>
    /^[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{Script=Arabic}]+$/u.test(word)
      ? [word]
      : (word.match(/.{1,3}/gu) ?? []),
  )

/** This many words in a row that nobody said are something left out. */
const LEFT_OUT = 2
/** With no word of it to look for, the voice still has to have said something of it. */
const SOMETHING = 3
/** What forCard puts where a secret or a code was. */
const MASKS = /\[(?:REDACTED:[a-z\d-]+|code of \d+ characters)\]/gu
/** How an address starts, which a voice spells in its own language. */
const SPELLED = new Set(['http', 'https', 'www'])

/** Whether `word` starts at `from` in what was heard, and how many heard words it took. */
function spansOf(word: string, heard: string[], from: number) {
  // "loja aurora" for "lojaaurora", and "h t t p" for "http".
  let run = ''

  for (let at = from; at < heard.length && run.length < word.length; at++) {
    run += heard[at] ?? ''
    if (run === word) return at - from + 1
  }

  return 0
}

/** The words of `words` said in their order, as many as can be: a word said earlier is no later one. */
function inOrder(words: string[], heard: string[]) {
  const best = Array.from({ length: words.length + 1 }, () =>
    new Array<number>(heard.length + 1).fill(0),
  )
  const at = (word: number, from: number) => best[word]?.[from] ?? 0
  const said = (word: number, from: number) => {
    const span = spansOf(words[word] ?? '', heard, from)

    return span ? { span, count: 1 + at(word + 1, from + span) } : { span, count: 0 }
  }

  for (let word = words.length - 1; word >= 0; word--)
    for (let from = heard.length - 1; from >= 0; from--)
      best[word]![from] = Math.max(at(word + 1, from), at(word, from + 1), said(word, from).count)
  const found = words.map(() => false)

  for (let word = 0, from = 0; word < words.length && from < heard.length;) {
    const { span, count } = said(word, from)

    if (span && count === at(word, from)) {
      found[word++] = true
      from += span
    } else if (at(word, from + 1) >= at(word + 1, from)) from++
    else word++
  }

  return found
}

/**
 * Whether the voice read a part out, in its order: no two words of it in a row are missing, nor the
 * last one. Symbols and numbers do not count, since a voice says them in words; a mask hides what no
 * one reads.
 */
export function readOut(said: string, judged: string) {
  const heard = spokenWords(said)
  const words = spokenWords(judged.replace(MASKS, ' ')).filter(
    (word) => word.length > 1 && !SPELLED.has(word),
  )
  const found = inOrder(words, heard)

  return (
    (found.at(-1) ?? heard.length >= SOMETHING) &&
    !found.some((_, at) => !found.slice(at, at + LEFT_OUT).includes(true))
  )
}
