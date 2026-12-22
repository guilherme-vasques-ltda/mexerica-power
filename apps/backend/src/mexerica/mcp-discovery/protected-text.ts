/** A header's value, the credential after its scheme, and the user and password of a Basic one. */
export function credentialsIn(value: string) {
  const [, scheme = '', credential = ''] = /^(\S+)\s+(\S.*)$/u.exec(value.trim()) ?? []

  if (scheme.toLowerCase() !== 'basic') return [value, credential]
  const pair = Buffer.from(credential, 'base64').toString()

  return [value, credential, pair, pair.slice(pair.indexOf(':') + 1)]
}

/** True when a text repeats a stored header or session id, in any form it could be echoed. */
export function containsProtected(text: string, values: readonly string[]) {
  const normalized = text.toLowerCase().replaceAll(/\s/gu, '')

  return protectedForms(values.flatMap(credentialsIn))
    .map((value) => value.replaceAll(/\s/gu, ''))
    .some((value) => value !== '' && normalized.includes(value))
}

export function protectedForms(values: readonly string[]) {
  return values.filter(Boolean).flatMap((value) => [
    value.toLowerCase(),
    Buffer.from(value)
      .toString('base64')
      .replace(/={1,2}$/u, '')
      .toLowerCase(),
    Buffer.from(value).toString('base64url').toLowerCase(),
  ])
}
