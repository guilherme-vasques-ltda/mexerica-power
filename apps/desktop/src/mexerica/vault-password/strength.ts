// How strong a Vault password looks (MEP-1017), for the meter only: length counts most, then
// variety; a repeated or common pattern counts as weak. The server never sees the password, so this
// is the one place that asks for a strong one.
export const MIN_PASSWORD_LENGTH = 12

export type Strength = 0 | 1 | 2 | 3 | 4

const COMMON = /(1234|abcd|qwer|asdf|senha|password|mexerica|0000|1111|aaaa)/i

export function passwordStrength(password: string): Strength {
  const length = password.length

  if (length < MIN_PASSWORD_LENGTH) return 0
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9\s]/, /\s/].filter((re) =>
    re.test(password),
  ).length
  const distinct = new Set(password.toLowerCase()).size
  let score = 1

  if (length >= 16) score++
  if (length >= 20) score++
  if (kinds >= 3) score++
  if (distinct < length / 3 || COMMON.test(password)) score = Math.min(score, 1)

  return Math.min(score, 4) as Strength
}

/** The password may be used: long enough, and not weak. */
export const strongEnough = (password: string) => passwordStrength(password) >= 2
