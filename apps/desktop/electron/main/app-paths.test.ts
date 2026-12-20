// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, before, mock, test } from 'node:test'

/** A throwaway appData directory holding a profile under each name. */
const appData = fs.mkdtempSync(path.join(os.tmpdir(), 'mexerica-app-paths-'))
const set = { names: [] as string[], paths: {} as Record<string, string> }
const pathReads: string[] = []
const oldProfiles = ['k8s-gui', 'Nuphos']

let userDataDir: string
const logged: string[] = []

/** A profile the way Chromium leaves one behind. */
function writeProfile(name: string): void {
  fs.mkdirSync(path.join(appData, name, 'Local Storage', 'leveldb'), { recursive: true })
  fs.writeFileSync(path.join(appData, name, 'Local Storage', 'leveldb', 'CURRENT'), '')
}

before(async () => {
  // This test is the packaged build, whatever the shell running it has set.
  delete process.env.VITE_DEV_SERVER_URL
  delete process.env.NUPHOS_E2E
  delete process.env.MEXERICA_SMOKE_HOME
  mock.method(console, 'log', (...args: unknown[]) => {
    logged.push(args.map(String).join(' '))
  })

  for (const name of oldProfiles) writeProfile(name)

  mock.module('electron', {
    namedExports: {
      app: {
        // What Electron reads from a packaged product's package.json.
        setName: (name: string) => {
          set.names.push(name)
        },
        setPath: (name: string, value: string) => {
          set.paths[name] = value
        },
        // What every other module sees when it asks, before and after `setPath`.
        getPath: (name: string) => {
          pathReads.push(name)

          return name === 'appData' ? appData : (set.paths[name] ?? '')
        },
      },
    },
  })

  ;({ userDataDir } = await import('./app-paths.ts'))
})

after(() => {
  fs.rmSync(appData, { recursive: true, force: true })
})

test('a packaged build names the app and uses its own profile even with legacy profiles present', () => {
  assert.deepEqual(set.names, ['Mexerica'])
  assert.equal(userDataDir, path.join(appData, 'Mexerica'))
  assert.equal(set.paths.userData, userDataDir)
  assert.deepEqual(pathReads, ['appData'])
})

test('selecting the profile leaves both original directories and their sentinels unchanged', () => {
  assert.deepEqual(fs.readdirSync(appData).sort(), [...oldProfiles].sort())
  for (const name of oldProfiles)
    assert.equal(
      fs.readFileSync(path.join(appData, name, 'Local Storage', 'leveldb', 'CURRENT'), 'utf8'),
      '',
    )
})

test('main.ts imports app-paths before any other module', () => {
  // Nothing behavioral can catch this. The modules that read userData do it while they
  // load, before main.ts runs a line of its own, so a reordered import silently hands them
  // Electron's default directory instead of the one chosen here.
  const main = fs.readFileSync(path.join(import.meta.dirname, '../main.ts'), 'utf8')
  const firstImport = main.split('\n').find((line) => line.startsWith('import '))

  assert.match(firstImport ?? '', /from '\.\/main\/app-paths'/)
})

test('outside the e2e harness, the data directory is never logged', () => {
  assert.deepEqual(
    logged.filter((line) => line.includes('[user-data]')),
    [],
  )
})

test('under the e2e harness, the data directory is logged for it to find', async () => {
  process.env.NUPHOS_E2E = '1'
  try {
    // A second copy of the module, loaded fresh with the variable set.
    const fresh = './app-paths.ts?e2e'

    const e2e = await import(fresh)

    assert.equal(e2e.isPackagedSmoke, false)
    assert.equal(e2e.userDataDir, userDataDir)
  } finally {
    delete process.env.NUPHOS_E2E
  }
  assert.ok(logged.some((line) => line === `[user-data] using ${userDataDir}`))
})

test('the smoke directory alone does not change the normal profile', async () => {
  process.env.MEXERICA_SMOKE_HOME = 'ignored-without-e2e'
  try {
    const fresh = './app-paths.ts?smoke-home-only'
    const isolated = await import(fresh)

    assert.equal(isolated.userDataDir, userDataDir)
    assert.equal(isolated.isPackagedSmoke, false)
  } finally {
    delete process.env.MEXERICA_SMOKE_HOME
  }
})

test('an explicit smoke profile sets home, appData, userData and sessionData before any reads', async () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(appData, 'mexerica-smoke-')))
  const paths = {
    home: path.join(root, 'home'),
    appData: path.join(root, 'app-data'),
    userData: path.join(root, 'app-data', 'Mexerica'),
    sessionData: path.join(root, 'session-data'),
  }

  for (const directory of Object.values(paths)) fs.mkdirSync(directory, { recursive: true })
  const reads = pathReads.length

  process.env.NUPHOS_E2E = '1'
  process.env.MEXERICA_SMOKE_HOME = root
  try {
    const fresh = './app-paths.ts?smoke'
    const isolated = await import(fresh)

    assert.equal(isolated.isPackagedSmoke, true)
    assert.equal(isolated.userDataDir, paths.userData)
    assert.deepEqual(set.paths, paths)
    assert.equal(pathReads.length, reads)
    assert.ok(logged.includes(`[user-data] using ${paths.userData}`))
    assert.ok(logged.includes('[user-data] smoke isolation active'))
    for (const name of oldProfiles) {
      assert.equal(
        fs.readFileSync(path.join(appData, name, 'Local Storage', 'leveldb', 'CURRENT'), 'utf8'),
        '',
      )
    }
  } finally {
    delete process.env.NUPHOS_E2E
    delete process.env.MEXERICA_SMOKE_HOME
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('invalid and redirected smoke paths fail before reading appData', async () => {
  const root = fs.mkdtempSync(path.join(appData, 'mexerica-smoke-'))
  const validRoot = fs.realpathSync(root)

  fs.mkdirSync(path.join(root, 'home'))
  fs.mkdirSync(path.join(root, 'session-data'))
  fs.symlinkSync(appData, path.join(root, 'app-data'), 'junction')
  fs.mkdirSync(path.join(appData, 'Mexerica'))
  const reads = pathReads.length
  const paths = { ...set.paths }

  process.env.NUPHOS_E2E = '1'
  try {
    for (const [index, invalid] of [
      '',
      'relative',
      path.parse(appData).root,
      appData,
      path.join(root, 'mexerica-smoke-missing'),
      validRoot,
    ].entries()) {
      process.env.MEXERICA_SMOKE_HOME = invalid
      const fresh = `./app-paths.ts?invalid-smoke-${index}`

      await assert.rejects(import(fresh), /Invalid packaged smoke|ENOENT/u)
    }
    assert.equal(pathReads.length, reads)
    assert.deepEqual(set.paths, paths)
  } finally {
    delete process.env.NUPHOS_E2E
    delete process.env.MEXERICA_SMOKE_HOME
    fs.rmSync(root, { recursive: true, force: true })
  }
})
