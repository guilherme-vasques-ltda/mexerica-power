import { Buffer } from './node/buffer.ts'
import { pageFetch } from './page-fetch.ts'

const g = globalThis as unknown as Record<string, unknown>

g.process = {
  env: {},
  argv: [],
  platform: 'linux',
  arch: 'x64',
  pid: 0,
  versions: { electron: 'web' },
  isMainFrame: true,
  cwd: () => '/web',
  on: () => undefined,
  once: () => undefined,
  off: () => undefined,
  exit: () => undefined,
  stdout: { on: () => undefined, write: () => true },
  stderr: { on: () => undefined, write: () => true },
  execArgv: [],
  execPath: '/web/node',
  resourcesPath: '/web',
  uptime: () => performance.now() / 1000,
  nextTick: (run: () => void) => queueMicrotask(run),
}
g.global = globalThis
// There is no computer behind this page (src/mexerica/computer/here.ts).
g.mexericaNoComputer = true
g.Buffer = Buffer
g.setImmediate = (run: () => void) => setTimeout(run, 0)

globalThis.fetch = pageFetch(globalThis.fetch.bind(globalThis))

// Node's timers are objects a caller may `unref`; the browser's are numbers.
for (const name of ['ref', 'unref'])
  // eslint-disable-next-line no-extend-native -- browser timer handles are numbers and Node callers call these
  Object.defineProperty(Number.prototype, name, {
    value(this: number) {
      return this
    },
  })
