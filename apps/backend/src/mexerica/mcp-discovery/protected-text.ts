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
