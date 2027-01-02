// Single words of a command: the program one names, a bundle of short options, the
// redirections among them, and words read back as a line the shell would run.

const REDIRECTS = new Set(['>', '<', '>&', '<<', '<<<'])

/** Whether a word is a bundle of short options that holds this letter, like `-rf` for `r`. */
export const shortOption = (word: string, letter: string) =>
  /^-[a-z]+$/iu.test(word) && word.slice(1).toLowerCase().includes(letter)

/** The words, without redirections and what they point at. */
export function withoutRedirects(words: string[]): string[] {
  return words.filter(
    (word, at) =>
      !REDIRECTS.has(word) &&
      !REDIRECTS.has(words[at - 1] ?? '') &&
      !(/^\d+$/u.test(word) && REDIRECTS.has(words[at + 1] ?? '')),
  )
}

const quoted = (word: string) => `'${word.replace(/'/gu, "'\\''")}'`

/** Words read back as one line the shell would run. */
export function joined(words: string[]): string {
  return words.map((word) => (/[\s;&|`$'"<>()#\\{}]/u.test(word) ? quoted(word) : word)).join(' ')
}

/** The program a word names: `/bin/rm` and `RM.EXE` both read as `rm`. */
export function program(word: string): string {
  return (word.split(/[\\/]/u).pop() ?? '').toLowerCase().replace(/\.exe$/u, '')
}

/**
 * A glob or a brace list in the program's place names whatever it matches. Alone on its line it
 * is a `case` pattern, which runs nothing.
 */
export function namedByGlob(words: string[], at: number): boolean {
  const name = words[at] ?? ''

  if (name.includes('{') && name.includes(',')) return true

  return words.length > at + 1 && /[*?]/u.test(name)
}
