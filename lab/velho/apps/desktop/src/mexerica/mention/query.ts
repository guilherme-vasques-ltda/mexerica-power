// What the composer's @ menu reads as a query and what matches it (MEP-509). The query may hold
// spaces, so a full name narrows the menu and ordinary text closes it once nothing matches.

/** `@` at a line start or after whitespace, so never inside an email address. */
const QUERY = /(?:^|\s)@(?!\s)([^@\n]{0,60})$/

export function mentionQuery(textBeforeCaret: string): string | null {
  const match = QUERY.exec(textBeforeCaret)

  return match ? match[1] : null
}

/** Accents, case and the editor's non-breaking spaces do not tell names apart. */
export const fold = (value: string) =>
  value.normalize('NFD').replace(/\p{M}/gu, '').replace(/\s+/g, ' ').toLowerCase()

/** One word matches anywhere in any value. With a space, only words of a name, from the start of
 *  one, so a sentence written after a mention does not match by accident. */
export function mentionMatches(
  query: string,
  names: readonly (string | null | undefined)[],
  others: readonly (string | null | undefined)[] = [],
): boolean {
  const needle = fold(query)

  if (!needle.includes(' '))
    return [...names, ...others].some((value) => value && fold(value).includes(needle))

  return names.some((value) => value && ` ${fold(value)}`.includes(` ${needle}`))
}
