// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, before, mock, test } from 'node:test'

/** An appData where the installed product has been running with its legacy profile. */
const appData = fs.mkdtempSync(path.join(os.tmpdir(), 'mexerica-app-paths-side-'))
const set = { names: [] as string[], paths: {} as Record<string, string> }

before(async () => {
  process.env.VITE_DEV_SERVER_URL = 'http://127.0.0.1'
  process.env.ATLAS_DEV_SUFFIX = 'preview/test'
  fs.mkdirSync(path.join(appData, 'k8s-gui', 'Local Storage'), { recursive: true })

  mock.module('electron', {
    namedExports: {
      app: {
        setName: (name: string) => {
          set.names.push(name)
        },
        setPath: (name: string, value: string) => {
          set.paths[name] = value
        },
        getPath: (name: string) => (name === 'appData' ? appData : (set.paths[name] ?? '')),
      },
    },
  })

  await import('./app-paths.ts')
})

after(() => {
  fs.rmSync(appData, { recursive: true, force: true })
})

test('a development instance uses its own sanitized profile beside the packaged apps', () => {
  assert.deepEqual(set.names, ['Mexerica Dev (preview-test)'])
  assert.equal(set.paths.userData, path.join(appData, 'Mexerica Dev (preview-test)'))
})
