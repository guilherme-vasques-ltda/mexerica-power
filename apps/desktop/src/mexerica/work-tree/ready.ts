import { t } from '../../i18n'

import type { PartStatus } from '../delegation-card/delegation'

/** How many of the work is ready, in words. */
export function readyOf(ends: readonly PartStatus[]): string {
  const done = ends.filter((status) => status === 'done').length
  const total = ends.length

  if (done === total) return t('All done|request')

  return done === 1
    ? t('1 of {total} done|tasks', { total })
    : t('{done} of {total} done|tasks', { done, total })
}
