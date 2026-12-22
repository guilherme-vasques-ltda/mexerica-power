// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

// An account that never picked a language still has the signup default
// ('en-US'; the picker only ever saves a shipped tag such as 'en'). Servers
// then wrote everything in English for people whose app is in another
// language. The first request that carries their locale saves it, once.
import { ObjectId } from 'mongodb'

import { logEvent } from '@/lib/observability'
import { users } from '@/lib/identity/shared'
import { resolveLanguage } from '@/mexerica/error-copy'

export const SIGNUP_DEFAULT = 'en-US'

export function languageToAdopt(
  accountLanguage: string | null | undefined,
  locale: { atlasLocale?: string | null; acceptLanguage?: string | null },
): string | null {
  if (accountLanguage !== SIGNUP_DEFAULT) return null
  const seen = resolveLanguage(locale)

  return seen === 'en' ? null : seen
}

/**
 * The language now on the account, or null when nothing changed. Only a
 * person's own session adopts: CLI tokens and agent runs speak for no one's app.
 * Never throws.
 */
export async function adoptRequestLanguage(
  user: { id: string; language?: string },
  locale: { atlasLocale?: string | null; acceptLanguage?: string | null },
  personSession: boolean,
): Promise<string | null> {
  const language = personSession ? languageToAdopt(user.language, locale) : null

  if (!language || !ObjectId.isValid(user.id)) return null
  try {
    const { modifiedCount } = await users().updateOne(
      { _id: new ObjectId(user.id), language: SIGNUP_DEFAULT },
      { $set: { language } },
    )

    return modifiedCount ? language : null
  } catch (error) {
    logEvent('warn', 'account.language.adopt_failed', {
      message: error instanceof Error ? error.message : String(error),
    })

    return null
  }
}
