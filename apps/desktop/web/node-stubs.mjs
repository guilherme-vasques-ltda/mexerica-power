// Node modules the shared code imports. The few that are plain computation work here; the rest
// load, and throw only when something calls them, which is how a missing capability shows up.
import { createRequire, isBuiltin } from 'node:module'

const PREFIX = '\0web-node:'
const NATIVE = new Set([
  '@kubernetes/client-node',
  'node-pty',
  '@napi-rs/keyring',
  'electron-updater',
  'ws',
  'archiver',
  'electron-chrome-extensions',
  'electron-log',
  'electron-log/main',
  'electron-log/main.js',
  'undici',
  // Read files of this computer's disk and windows of its own.
  'pdf-lib',
  'tldts',
])
const REAL = {
  'node:path': 'path.ts',
  path: 'path.ts',
  'node:crypto': 'crypto.ts',
  crypto: 'crypto.ts',
  'node:timers/promises': 'timers.ts',
  'node:buffer': 'buffer.ts',
  buffer: 'buffer.ts',
  'node:url': 'url.ts',
  url: 'url.ts',
  'node:os': 'os.ts',
  os: 'os.ts',
  'node:util': 'util.ts',
  util: 'util.ts',
  'node:events': 'events.ts',
  events: 'events.ts',
}
const require = createRequire(import.meta.url)

export function nodeStubs(dir) {
  return {
    name: 'web-node-stubs',
    enforce: 'pre',
    resolveId(id) {
      if (REAL[id]) return `${dir}/node/${REAL[id]}`
      if (isBuiltin(id) || NATIVE.has(id)) return PREFIX + id
      return null
    },
    load(id) {
      if (!id.startsWith(PREFIX)) return null
      const name = id.slice(PREFIX.length)
      let names = []
      try {
        names = Object.keys(require(name))
      } catch {
        names = []
      }
      const extra =
        { 'electron-updater': ['autoUpdater'], undici: ['ProxyAgent', 'Agent'] }[name] ?? []
      const valid = [...new Set([...names, ...extra])].filter(
        (n) => /^[A-Za-z_$][\w$]*$/.test(n) && n !== 'default',
      )
      return [
        `import { stub } from ${JSON.stringify(`${dir}/node/stub.ts`)}`,
        `const all = stub(${JSON.stringify(name)})`,
        ...valid.map((n, i) => `const v${i} = all[${JSON.stringify(n)}]; export { v${i} as ${n} }`),
        'export default all',
      ].join('\n')
    },
  }
}
