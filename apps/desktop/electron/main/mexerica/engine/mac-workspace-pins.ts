export const helperNames = [
  'mac-read.node',
  'mac-mutate.node',
  'mac-command',
  'mac-approval.node',
] as const
type HelperName = (typeof helperNames)[number]
export type MacPins = Record<HelperName, string>

export function macPins(input: unknown): MacPins {
  if (!input || typeof input !== 'object' || Object.keys(input).length !== helperNames.length)
    throw new Error('Missing Mac workspace helpers')
  const pins = input as MacPins

  if (
    !helperNames.every(
      (name) =>
        Object.hasOwn(pins, name) &&
        typeof pins[name] === 'string' &&
        /^[a-f0-9]{64}$/u.test(pins[name]),
    )
  )
    throw new Error('Invalid Mac workspace helpers')

  return Object.freeze({ ...pins })
}
