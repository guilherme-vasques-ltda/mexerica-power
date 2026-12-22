import { AppError } from '@/lib/errors'
import { findEmbeddedSecret } from '@/lib/secrets/scan'

/** Refuses instruction text that holds a key or token. The refusal never carries the text. */
export async function assertNoSecretInInstructions(...texts: (string | undefined)[]) {
  for (const text of texts) {
    if (text && (await findEmbeddedSecret(text)))
      throw new AppError(
        422,
        'secret_not_allowed',
        "Instructions can't contain keys or tokens. Remove them from the text and keep them in the Vault.",
      )
  }
}
