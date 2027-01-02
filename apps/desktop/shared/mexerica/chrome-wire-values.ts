export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export const opaque = (value: unknown): value is string =>
  typeof value === 'string' && /^[\w-]{1,128}$/u.test(value)
