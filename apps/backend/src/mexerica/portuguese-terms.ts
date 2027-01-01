// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

// Only unambiguous work-related forms. "ão" alone has several different plurals.
// Do not stem ids, product names or arbitrary English words.
const forms = new Map<string, string>()
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

for (const word of [
  'reunião',
  'decisão',
  'versão',
  'revisão',
  'permissão',
  'sessão',
  'discussão',
  'conexão',
  'previsão',
  'proposta',
  'relatório',
  'prazo',
  'projeto',
  'procedimento',
  'documento',
  'política',
  'contrato',
]) {
  const plural = word.endsWith('ão') ? `${word.slice(0, -2)}ões` : `${word}s`

  forms.set(fold(word), word)
  forms.set(fold(plural), word)
}

export function singularPortuguese(token: string) {
  const word = fold(token)

  return (
    forms.get(word) ??
    (/^\p{L}{3,}c(?:ao|oes)$/u.test(word) ? word.replace(/c(?:ao|oes)$/u, 'ção') : undefined)
  )
}

/** One form for a plain word and its plural in -s ("troca", "trocas"), only to compare two texts. */
export const withoutPlural = (word: string) =>
  /^\p{L}{3,}[aeiou]s$/u.test(word) ? word.slice(0, -1) : word

export function portugueseAlternatives(query: string) {
  const terms = new Set<string>()

  for (const match of query.matchAll(
    /(?<![\p{L}\p{M}\p{N}_.-])[\p{L}\p{M}]{4,48}(?![\p{L}\p{M}\p{N}_-])/gu,
  )) {
    const word = match[0]
    const singular = singularPortuguese(word)

    if (!singular) continue
    const plural = singular.endsWith('ão') ? `${singular.slice(0, -2)}ões` : `${singular}s`

    terms.add(fold(singular) === fold(word) ? plural : singular)
    if (terms.size === 12) break
  }

  return terms
}
