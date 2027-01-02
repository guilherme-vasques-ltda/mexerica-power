/** Small checks for JSON the server sent. */
export const record = (value: unknown): Record<string, unknown> | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null

export const strings = (value: unknown): string[] | null =>
  Array.isArray(value) && value.every((item) => typeof item === 'string') ? value : null

export const text = (value: unknown): value is string => typeof value === 'string'
export const textOrNull = (value: unknown): value is string | null => value === null || text(value)
export const optionalText = (value: unknown): value is string | undefined =>
  value === undefined || text(value)
export const oneOf = <T extends string>(value: unknown, options: readonly T[]): value is T =>
  text(value) && (options as readonly string[]).includes(value)
