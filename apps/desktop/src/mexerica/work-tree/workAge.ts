import { locale } from '../../i18n/index.ts'

const MINUTE = 60_000

/** How long since something moved, as short as the language writes it: “6 min”. */
export function workAge(iso: string | null | undefined, now: number): string {
  const at = iso ? Date.parse(iso) : Number.NaN

  if (Number.isNaN(at)) return ''
  const minutes = Math.max(1, Math.round((now - at) / MINUTE))
  const [value, unit] =
    minutes < 60
      ? [minutes, 'minute']
      : minutes < 24 * 60
        ? [Math.round(minutes / 60), 'hour']
        : [Math.round(minutes / (24 * 60)), 'day']

  return new Intl.NumberFormat(locale, {
    style: 'unit',
    unit: unit as string,
    unitDisplay: 'short',
  }).format(value as number)
}
