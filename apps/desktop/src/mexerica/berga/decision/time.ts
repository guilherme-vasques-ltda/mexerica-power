import { locale } from '../../../i18n'

export const formatTime = (value: string) => new Date(value).toLocaleString(locale)
export const fromLocal = (value: string) => (value ? new Date(value).toISOString() : undefined)
export function toLocal(value?: string) {
  if (!value) return ''
  const date = new Date(value)

  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}
