import { findSecrets } from '@/lib/secrets/scan'

function documentValid(value: string, length: 11 | 14) {
  if (value.length !== length || /^(\d)\1+$/.test(value)) return false
  for (const end of [length - 2, length - 1]) {
    let sum = 0

    for (let i = 0; i < end; i++) {
      const weight = length === 11 ? end + 1 - i : ((end - 1 - i) % 8) + 2

      sum += Number(value[i]) * weight
    }
    const remainder = sum % 11

    if (Number(value[end]) !== (remainder < 2 ? 0 : 11 - remainder)) return false
  }

  return true
}

function card(value: string) {
  if (value.length < 13 || value.length > 19 || /^(\d)\1+$/.test(value)) return false
  let sum = 0

  for (let i = 0; i < value.length; i++) {
    const digit = Number(value[i]) * ((value.length - i) % 2 ? 1 : 2)

    sum += digit > 9 ? digit - 9 : digit
  }

  return sum % 10 === 0
}

/** Never return a match or a substring to the caller. */
export async function groupRisk(text: string) {
  const normalized = text.normalize('NFKC').replace(/\p{Cf}/gu, '')

  if (/\bpix\b/i.test(normalized)) {
    for (const match of normalized.matchAll(/\bpix\b/gi)) {
      const near = normalized.slice(Math.max(0, match.index - 80), match.index + 83)

      const address = /\S@\S/.test(near)
      const phone = /\d{8}/.test(near.replace(/[ ().+/-]/g, ''))
      const randomKey = /[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}/i.test(near)

      if (address || phone || randomKey) return 'pix'
    }
  }
  // Check each possible end at a digit boundary. A second number after a space
  // must not hide the first identifier, or make a prefix of a long number match.
  for (const start of normalized.matchAll(/(?<!\d)\d/g)) {
    let digits = ''

    for (let at = start.index; at < normalized.length && digits.length < 19; at++) {
      const ch = normalized[at]!

      if (/[\s.\-/]/.test(ch)) continue
      if (!/\d/.test(ch)) break
      digits += ch
      if (/\d/.test(normalized[at + 1] ?? '')) continue
      if (documentValid(digits, 11)) return 'cpf'
      if (documentValid(digits, 14)) return 'cnpj'
      if (card(digits)) return 'card'
    }
  }

  return (await findSecrets(normalized)).length ? 'secret' : null
}
