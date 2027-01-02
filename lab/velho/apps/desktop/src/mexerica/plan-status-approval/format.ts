import { locale } from '../../i18n'

const dateFormat = new Intl.DateTimeFormat(locale, {
  dateStyle: 'medium',
  timeStyle: 'short',
})

export const localExpiration = (date: number) => dateFormat.format(date)
