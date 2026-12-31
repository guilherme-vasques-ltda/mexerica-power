export const promisify =
  (run: (...args: unknown[]) => void) =>
  (...args: unknown[]) =>
    new Promise((resolve, reject) => {
      run(...args, (error: unknown, value: unknown) =>
        error ? reject(error as Error) : resolve(value),
      )
    })
export const inspect = (value: unknown) => String(value)
export const format = (...values: unknown[]) => values.map(String).join(' ')
export const isDeepStrictEqual = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
export const stripVTControlCharacters = (text: string) =>
  text.replace(/\u001B\[[\d;]*[A-Za-z]/gu, '')
export const parseArgs = () => ({ values: {}, positionals: [] })
export const TextDecoder = globalThis.TextDecoder
export const TextEncoder = globalThis.TextEncoder
export const types = {}
export default { promisify, inspect, format, isDeepStrictEqual, stripVTControlCharacters, types }
