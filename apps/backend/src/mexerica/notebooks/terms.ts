import { singularPortuguese } from '@/mexerica/portuguese-terms'

export const normalize = (text: string) =>
  text
    .normalize('NFKD')
    .replace(/[\p{Cf}\p{M}]/gu, '')
    .toLowerCase()
export const terms = (text: string) => [
  ...new Set(
    (normalize(text).match(/[\p{L}\p{N}]+/gu) ?? []).map(
      (word) => singularPortuguese(word) ?? word,
    ),
  ),
]
