// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/** `access` narrowed to an exchanged token's limit. */
export function limitCredentialAccess<T extends Record<string, unknown>>(
  access: T,
  limit: Readonly<Record<string, readonly string[]>>,
): T {
  const limited: Record<string, unknown> = { ...access }

  for (const [key, selected] of Object.entries(access)) {
    if (selected !== undefined && !Array.isArray(selected)) continue
    const allowed = limit[key] ?? []

    limited[key] = selected
      ? (selected as string[]).filter((id) => allowed.includes(id))
      : [...allowed]
  }
  delete limited.allCredentials
  delete limited.allDevices

  return limited as T
}
