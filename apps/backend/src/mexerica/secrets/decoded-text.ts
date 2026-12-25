// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

/**
 * Every string inside `value`, one per line. Scan this instead of its JSON: there a line break is
 * written `\n`, and the letter glues itself to the token that opens the next line.
 */
export function decodedText(value: unknown): string {
  const found: string[] = []
  const pending = [value]

  for (const item of pending) {
    if (typeof item === 'string') found.push(item)
    else if (item && typeof item === 'object')
      for (const inner of Object.values(item) as unknown[]) pending.push(inner)
  }

  return found.join('\n')
}
