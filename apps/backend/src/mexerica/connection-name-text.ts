import { AppError } from '@/lib/errors'

const characters = new Intl.Segmenter()

export function normalizeName(name: string) {
  const normalized = name.normalize('NFC').trim().replace(/\s+/gu, ' ')

  if (
    /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(name) ||
    normalized.length === 0 ||
    Array.from(characters.segment(normalized)).length > 64
  ) {
    throw new AppError(400, 'invalid_connection_name', 'Enter a name of 1 to 64 characters')
  }

  return normalized
}
