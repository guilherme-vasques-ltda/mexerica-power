// Notes and contacts never keep a password, a code, a key or anything from the Vault (MEPO-487):
// the server's secret scanner, plus the words people use when they type one out by hand.
import { findSecrets } from '@/lib/secrets/scan'

const WORD =
  '(?:senhas?|password|passwd|passcode|contrase[nñ]a|pin|otp|cvv|cvc|2fa|token|api[ _-]?key|chave (?:de )?api|chave secreta|secret|c[oó]digo (?:de )?(?:verifica[cç][aã]o|acesso|seguran[cç]a|confirma[cç][aã]o|autentica[cç][aã]o)|verification code|one[- ]time code|c[oó]digo de verificaci[oó]n)'
const TYPED = new RegExp(
  `(?<![\\p{L}\\p{N}])${WORD}(?![\\p{L}\\p{N}])[^\\n:=]{0,30}?(?::|=|(?<![\\p{L}])(?:é|is|es)(?![\\p{L}]))\\s*\\S{3,}`,
  'iu',
)

/** Why this text cannot be saved in Notes or People, or null when it carries no secret. */
export async function secretIn(texts: (string | undefined)[]): Promise<string | null> {
  for (const text of texts) {
    if (!text) continue
    if (TYPED.test(text) || (await findSecrets(text)).length > 0)
      return 'This looks like a password, code or key. Notes and People never keep secrets: leave it out, and point the person to the Vault.'
  }

  return null
}
