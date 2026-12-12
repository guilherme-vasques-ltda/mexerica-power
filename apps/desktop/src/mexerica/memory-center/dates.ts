// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
export function localTime(iso: string | null) {
  if (!iso) return ''
  const date = new Date(iso)

  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}

// A blank field clears validity. Reject past times and invalid dates.
export function expiration(value: string) {
  if (!value) return null
  const date = new Date(value)

  return date.getTime() > Date.now() ? date.toISOString() : undefined
}
