type Pins = Readonly<Record<'mac-window.node' | 'cua-driver', string>>
declare const __MEXERICA_SCREEN_PINS__: unknown

export function screenPins(value: unknown): Pins {
  const fields = value as Pins

  if (
    !value ||
    typeof value !== 'object' ||
    Object.keys(value).length !== 2 ||
    !(['mac-window.node', 'cua-driver'] as const).every(
      (name) =>
        Object.hasOwn(value, name) &&
        typeof fields[name] === 'string' &&
        /^[a-f0-9]{64}$/u.test(fields[name]),
    )
  )
    throw new Error('Invalid screen helpers.')

  return Object.freeze({ ...fields })
}

export const screenBuild =
  process.platform === 'darwin' &&
  typeof __MEXERICA_SCREEN_PINS__ !== 'undefined' &&
  __MEXERICA_SCREEN_PINS__
    ? screenPins(__MEXERICA_SCREEN_PINS__)
    : null
