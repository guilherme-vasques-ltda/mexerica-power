// Closed JSON records for Bun, Electron and the renderer. No coercion or ignored fields.
export type Guard<T> = (input: unknown) => input is T
export type Infer<G> = G extends Guard<infer T> ? T : never

export type Shape = Record<string, Guard<unknown>>
type Fields<S extends Shape> = { [K in keyof S]: Infer<S[K]> }

export function record<S extends Shape>(shape: S): Guard<Fields<S>>
export function record<S extends Shape, O extends Shape>(
  shape: S,
  optional: O,
): Guard<Fields<S> & Partial<Fields<O>>>
export function record(shape: Shape, optional?: Shape): Guard<unknown> {
  const keys = Object.keys(shape)
  return (value): value is unknown => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false
    const proto = Object.getPrototypeOf(value)
    if (proto !== Object.prototype && proto !== null) return false
    const fields = value as Record<string, unknown>
    const names = Reflect.ownKeys(fields)
    if (!optional && names.length !== keys.length) return false
    if (!keys.every((key) => Object.hasOwn(fields, key) && shape[key]!(fields[key]))) return false
    return (
      !optional ||
      names.every(
        (key) =>
          typeof key === 'string' &&
          (Object.hasOwn(shape, key) ||
            (Object.hasOwn(optional, key) && optional[key]!(fields[key]))),
      )
    )
  }
}

export function union<G extends Guard<unknown>[]>(...guards: G): Guard<Infer<G[number]>> {
  return (v): v is Infer<G[number]> => guards.some((guard) => guard(v))
}

export function literal<const T extends readonly (string | number | boolean | null)[]>(
  ...values: T
): Guard<T[number]> {
  return (v): v is T[number] => values.some((value) => value === v)
}

export function refine<T>(guard: Guard<T>, check: (v: T) => boolean): Guard<T> {
  return (v): v is T => guard(v) && check(v)
}

export const bool = (v: unknown): v is boolean => typeof v === 'boolean'
export const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
export const positive = refine(finite, (v) => v > 0)
export const counter = refine(finite, (v) => Number.isSafeInteger(v) && v >= 0)
export const id = (v: unknown): v is string =>
  typeof v === 'string' && /^[a-zA-Z0-9._:-]{1,128}$/.test(v)
export const label = (v: unknown): v is string => typeof v === 'string' && v.length <= 512
export const scope = { sessionId: id, generation: counter }
