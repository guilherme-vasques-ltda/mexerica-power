import { locale } from '../../i18n'

const unit = (value: number, name: 'hour' | 'minute') =>
  new Intl.NumberFormat(locale, { style: 'unit', unit: name, unitDisplay: 'short' }).format(value)

/** 2.17 reads "2 hr 10 min". */
export function hoursAndMinutes(hours: number): string {
  const minutes = Math.floor(hours * 60)
  const whole = Math.floor(minutes / 60)

  return [
    whole > 0 && unit(whole, 'hour'),
    (minutes % 60 || !whole) && unit(minutes % 60, 'minute'),
  ]
    .filter(Boolean)
    .join(' ')
}
