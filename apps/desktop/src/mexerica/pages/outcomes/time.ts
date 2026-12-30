import { locale } from '../../../i18n'

export const updatedSeconds = ({ updatedAt }: { updatedAt: string }) => Date.parse(updatedAt) / 1000
export const formatDate = (date: number) =>
  new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(date)
export const percentage = (change: number) =>
  new Intl.NumberFormat(locale, {
    style: 'percent',
    maximumFractionDigits: 1,
    signDisplay: 'exceptZero',
  }).format(change)
