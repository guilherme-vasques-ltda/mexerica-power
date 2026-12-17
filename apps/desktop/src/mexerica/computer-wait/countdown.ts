import { t } from '../../i18n/index.ts'

/** Time left before a held send's deadline: hours while there are any, then minutes, then seconds. */
export function remainingLabel(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = total % 60

  if (hours > 0) return t('{hours}h {minutes}min', { hours, minutes })
  if (minutes > 0) return t('{minutes}min {seconds}s', { minutes, seconds })

  return t('{seconds}s', { seconds })
}

/** How often the label changes: every second in the last hour, else twice a minute. */
export const tickMs = (ms: number) => (ms > 60 * 60_000 ? 30_000 : 1_000)
