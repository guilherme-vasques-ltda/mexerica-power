export const setTimeout = (ms: number, value?: unknown) =>
  new Promise((resolve) => globalThis.setTimeout(() => resolve(value), ms))
export const setImmediate = () => new Promise((resolve) => globalThis.setTimeout(resolve, 0))
