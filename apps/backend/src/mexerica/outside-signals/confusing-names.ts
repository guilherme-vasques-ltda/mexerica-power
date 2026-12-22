// Names made to be mistaken for another one. Alphabets are only compared inside one word, so a
// name written all in Russian or Greek is never strange by itself.
const LATIN_RE = /\p{Script=Latin}/u
const LOOKALIKE_SCRIPT_RE = /[\p{Script=Cyrillic}\p{Script=Greek}]/u
const NOT_SHOWN_RE = /[\p{Cc}\p{Cf}\p{Variation_Selector}\u034f]/u

// Characters most fonts draw alike, Cyrillic and Greek ones included, folded to one of them.
const ALIKE: readonly (readonly [RegExp, string])[] = [
  [/[0\u043e\u03bf]/g, 'o'],
  [/[1i|\u0456\u03b9\u04cf]/g, 'l'],
  [/rn/g, 'm'],
  [/vv/g, 'w'],
  [/[\u0430\u03b1]/g, 'a'],
  [/\u0435/g, 'e'],
  [/[\u0440\u03c1]/g, 'p'],
  [/\u0441/g, 'c'],
  [/[\u0445\u03c7]/g, 'x'],
  [/\u0443/g, 'y'],
  [/\u0455/g, 's'],
]

function mixesAlphabets(name: string) {
  return name
    .split(/\P{L}+/u)
    .some((word) => LATIN_RE.test(word) && LOOKALIKE_SCRIPT_RE.test(word))
}

function shape(name: string) {
  return ALIKE.reduce(
    (text, [pattern, letter]) => text.replaceAll(pattern, letter),
    name.normalize('NFKC').toLowerCase(),
  )
}

/**
 * The names of one session that could be read as another one: two different names drawn alike
 * (list_all and list_a1l), or a name that mixes alphabets in a word or hides a character.
 */
export function confusingNames(names: Iterable<string>): ReadonlySet<string> {
  const all = new Set(names)
  const byShape = Map.groupBy(all, shape)
  const alike = [...byShape.values()].filter(
    (group) => new Set(group.map((name) => name.toLowerCase())).size > 1,
  )

  return new Set([
    ...alike.flat(),
    ...[...all].filter((name) => NOT_SHOWN_RE.test(name) || mixesAlphabets(name)),
  ])
}
