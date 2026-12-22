/** True when a text repeats a stored header or session id, in any form it could be echoed. */
export function containsProtected(text: string, values: readonly string[]) {
  const normalized = text.toLowerCase().replaceAll(/\s/gu, '')
  const plain = values.flatMap((value) => [value, value.replace(/^Bearer\s+/iu, '')])

  return protectedForms(plain)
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
