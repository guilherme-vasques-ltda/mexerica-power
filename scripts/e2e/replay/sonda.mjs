import { createRequire, syncBuiltinESMExports } from 'node:module'
const cp = createRequire(import.meta.url)('node:child_process')
const real = cp.execFileSync
cp.execFileSync = (file, args, options) => {
  if (!Array.isArray(args) || args[0] !== '--focus') return real(file, args, options)
  const from = performance.now()
  const tell = (what, said) => console.log('BENCH_FOCUS ' + JSON.stringify({ at: Date.now(), ms: Math.round(performance.now() - from), what, said: String(said ?? '').slice(0, 300) }))
  try {
    const out = real(file, args, options)
    tell('ok', out)
    return out
  } catch (error) {
    tell([error.code, error.signal, error.status].join(), error.stdout)
    throw error
  }
}
syncBuiltinESMExports()
