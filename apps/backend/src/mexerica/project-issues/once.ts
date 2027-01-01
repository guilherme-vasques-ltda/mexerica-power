// A creation that carries the app's UUID as its Linear id, so asking again never makes a second.
import { AppError } from '@/lib/errors'

import { LinearApiError } from '../linear/api'

export const refused = () => new AppError(502, 'linear_failed', 'Linear did not make the change')

/** Runs a creation; when it exists already, or no answer says, looks for it by its id. */
export async function once<T>(create: () => Promise<T>, find: () => Promise<T | null>): Promise<T> {
  try {
    return await create()
  } catch (error) {
    if (!(error instanceof LinearApiError) || !(error.alreadyExists || error.status >= 500))
      throw error
    const existing = await find().catch((lookup: unknown) => {
      if (lookup instanceof AppError && lookup.code === 'linear_not_found') return null
      if (lookup instanceof LinearApiError) return null
      throw lookup
    })

    if (!existing) throw error

    return existing
  }
}
