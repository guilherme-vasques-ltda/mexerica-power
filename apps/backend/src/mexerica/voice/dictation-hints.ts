export type DictationHints = Readonly<{ language?: 'pt-BR' | 'pt-PT'; vocabulary: string[] }>

export function dictationHints(
  version: unknown,
  language: unknown,
  prompt?: string,
): DictationHints | undefined {
  if (version !== '1') return undefined

  return {
    language: language === 'pt-BR' || language === 'pt-PT' ? language : undefined,
    vocabulary: [
      ...new Set(
        prompt
          ?.split(',')
          .map((term) => term.trim().replace(/\.$/u, ''))
          .filter((term) => /^[\p{L}\p{M}\p{N}][\p{L}\p{M}\p{N} ._+'’&/-]{0,49}$/u.test(term)),
      ),
    ].slice(0, 32),
  }
}
