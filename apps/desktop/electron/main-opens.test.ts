// The whole main process, built as in the app, has to start with whatever the app is opened with.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { build } from 'vite'
import { resolveViteConfig, withExternalBuiltins } from 'vite-plugin-electron'

import { electronMainBuild } from '../vite.config.ts'

/** An Electron that takes any call and is never ready, so that only the start runs. */
const electron = (names: string[]) => `
const any = () => {
  const made = new Map()
  return new Proxy(class {}, {
    get: (_, key) => {
      if (key === 'then') return undefined
      if (key === Symbol.toPrimitive) return () => ''
      if (!made.has(key)) made.set(key, any())
      return made.get(key)
    },
    apply: () => any(),
  })
}
${names.map((name) => `exports.${name} = any()`).join('\n')}
const known = {
  isPackaged: true,
  commandLine: { hasSwitch: () => false, appendSwitch: () => {} },
  getPath: () => process.env.HOME,
  getAppPath: () => process.env.HOME,
  getVersion: () => '0.0.0',
  whenReady: () => new Promise(() => {}),
}
exports.app = new Proxy({}, { get: (_, key) => known[key] ?? any() })
`

const start = `
import { registerHooks } from 'node:module'
const [electron, main, ...given] = JSON.parse(process.env.START)
registerHooks({
  resolve: (name, context, next) =>
    /^electron(\\/main)?$/.test(name) ? { url: electron, shortCircuit: true } : next(name, context),
})
process.argv = [process.execPath, ...given]
process.resourcesPath = process.env.HOME
await import(main)
process.stdout.write('started', () => process.exit())
`

test('the built app starts with nothing, a flag, a link or a file', async (t) => {
  const desktop = fileURLToPath(new URL('../', import.meta.url))
  const directory = await mkdtemp(path.join(desktop, '.main-opens-'))

  t.after(() => rm(directory, { recursive: true, force: true }))
  const home = path.join(directory, 'home')
  const outDir = path.join(directory, 'dist')
  const result = await build(
    withExternalBuiltins(
      resolveViteConfig({
        entry: path.join(desktop, 'electron/main.ts'),
        vite: { root: desktop, logLevel: 'silent', build: { ...electronMainBuild, outDir } },
      }),
    ),
  )
  const bundle = Array.isArray(result) ? result[0] : result

  assert.ok(bundle && 'output' in bundle)
  const chunks = bundle.output.filter((item) => item.type === 'chunk')
  const entry = chunks.find((chunk) => chunk.isEntry)

  assert.ok(entry)
  const names = chunks.flatMap(({ code }) =>
    [...code.matchAll(/import\s*\{([^}]*)\}\s*from\s*["'`]electron["'`]/gu)].flatMap(([, list]) =>
      list!.split(',').map((one) => one.trim().split(/\s/u)[0]!),
    ),
  )
  const fake = path.join(directory, 'electron.cjs')
  const file = path.join(directory, 'notes.txt')

  await mkdir(home)
  await writeFile(file, 'notes')
  await writeFile(fake, electron([...new Set(names)]))

  for (const given of [[], ['--updated'], ['mexerica://open'], [file]]) {
    const { status, stdout, stderr } = spawnSync(
      process.execPath,
      ['--input-type=module', '--eval', start],
      {
        cwd: directory,
        encoding: 'utf8',
        timeout: 60_000,
        env: {
          PATH: process.env.PATH,
          HOME: home,
          USERPROFILE: home,
          START: JSON.stringify([
            pathToFileURL(fake).href,
            pathToFileURL(path.join(outDir, entry.fileName)).href,
            ...given,
          ]),
        },
      },
    )

    assert.ok(
      status === 0 && stdout.endsWith('started'),
      `${given.join(' ') || 'nothing'}: ${stderr}`,
    )
  }
})
