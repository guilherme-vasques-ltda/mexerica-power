import { ObjectId } from 'mongodb'

import { db } from '@/lib/db'
import { logError } from '@/lib/observability'

/**
 * Only the two letters Cloudflare reports for a sign-in, kept on the account for the admin's list
 * of sign-ups. The address behind it is never kept here. The fields live in the account's own
 * document, so deleting the account deletes them.
 */
export type SignInCountryFields = {
  /** The country of the sign-in that created the account; set once. */
  countryCode?: string
  /** The country of the latest sign-in that had one. */
  lastSignInCountry?: string
}

// Only an account this new is a sign-up, the same window the sign-up source uses.
const SIGNUP_WINDOW_MS = 60 * 60 * 1000
const COUNTRY = /^[A-Z]{2}$/

const accounts = () => db().collection<SignInCountryFields & { createdAt: Date }>('users')

/** Never fails the sign-in; a sign-in with no country (not behind Cloudflare) writes nothing. */
export async function recordSignInCountry(
  userId: string,
  createdAt: string,
  country: string | undefined,
  now = Date.now(),
): Promise<void> {
  if (!country || !COUNTRY.test(country) || !ObjectId.isValid(userId)) return
  const isSignup = now - Date.parse(createdAt) <= SIGNUP_WINDOW_MS

  try {
    await accounts().updateOne({ _id: new ObjectId(userId) }, [
      {
        $set: {
          lastSignInCountry: country,
          ...(isSignup ? { countryCode: { $ifNull: ['$countryCode', country] } } : {}),
        },
      },
    ])
  } catch (error) {
    logError('sign_in_country.record_failed', error)
  }
}
