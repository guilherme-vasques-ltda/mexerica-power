import { config } from '@/config'

const words = new Set([
  'arrombado',
  'arrombada',
  'cabronazo',
  'cunt',
  'desgracado',
  'desgracada',
  'filhodaputa',
  'filhadaputa',
  'fodase',
  'fuck',
  'fucker',
  'fuckyou',
  'gilipollas',
  'hijodeputa',
  'hijadeputa',
  'motherfucker',
  'pendejazo',
  'putaquetepariu',
])
const phrases = [
  ['filho', 'da', 'puta'],
  ['filha', 'da', 'puta'],
  ['foda', 'se'],
  ['vai', 'tomar', 'no', 'cu'],
  ['fuck', 'you'],
  ['piece', 'of', 'shit'],
  ['hijo', 'de', 'puta'],
  ['hija', 'de', 'puta'],
  ['vete', 'a', 'la', 'mierda'],
  ['puta', 'que', 'te', 'pariu'],
]

export function offensiveProfileName(value: string): boolean {
  const tokens =
    value
      .normalize('NFKD')
      .toLowerCase()
      .replace(/[\p{M}\p{Cf}]/gu, '')
      .match(/[\p{L}\p{N}]+/gu) ?? []

  return tokens.some(
    (token, index) =>
      words.has(token) ||
      phrases.some((phrase) => phrase.every((part, i) => tokens[index + i] === part)),
  )
}

export const publicationReviewEnabled = () => config.mexericaModeration?.publicationReview

export function importedProfileName(value: string, fallback: string): string {
  return publicationReviewEnabled() && offensiveProfileName(value) ? fallback : value
}
