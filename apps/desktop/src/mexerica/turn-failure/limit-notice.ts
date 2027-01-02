import { t } from '../../i18n/index.ts'

/**
 * A reply cut halfway that goes on by itself, in the person's language: by the code the
 * server puts on the notice, so it never says to try again later.
 */
export function limitGoesOnText(code: string | undefined): string | undefined {
  if (code === 'limit_waits')
    return t(
      'The usage limit was reached. Part of this was already done, and the Agent goes on from there by itself when the limit renews.',
    )
  if (code === 'limit_moved')
    return t(
      'The usage limit was reached. Part of this was already done. The Agent moved to another AI and goes on from there by itself.',
    )
  if (code === 'memory_waits')
    return t(
      "The Agent's computer ran out of memory, so this reply stopped halfway. What was done is kept, and the Agent goes on from there by itself in a few minutes.",
    )

  return undefined
}
