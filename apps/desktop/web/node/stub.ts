/** What a call answers here. The disk is simply empty, which the shared code already handles. */
function refusal(path: string): unknown {
  const error = Object.assign(new Error(`Not available in the browser: ${path}`), {
    code: path.includes('fs') ? 'ENOENT' : 'ENOTSUP',
  })

  if (path.endsWith('.existsSync')) return false
  if (
    /(diagnostics_channel\.subscribe|BlockList\.\w+|\.(mkdirSync|rmSync|chmodSync|unlinkSync))$/u.test(
      path,
    )
  )
    return undefined
  if (/fs[/.]promises\./u.test(path)) return Promise.reject(error)
  throw error
}

/** A module that can be loaded and taken apart, and refuses once one of its functions is called. */
export function stub(name: string): Record<string, unknown> {
  const make = (path: string): unknown =>
    new Proxy(
      class Refusal {
        readonly refused = true
      },
      {
        get: (target, key) => {
          if (key === 'prototype') return Reflect.get(target, key)
          if (key === Symbol.toPrimitive) return () => path
          if (typeof key === 'symbol' || key === 'then') return undefined

          return make(`${path}.${key}`)
        },
        apply: () => (path.endsWith('.createRequire') ? make('require') : refusal(path)),
        // Shared modules build some of these as they load; using one is what refuses.
        construct: () => make(path) as object,
      },
    )

  return make(name) as Record<string, unknown>
}
