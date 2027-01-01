import { locale } from '../../../../i18n'

export const inWords = (names: string[]) =>
  new Intl.ListFormat(locale, { type: 'conjunction' }).format(names)
