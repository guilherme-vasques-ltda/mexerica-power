// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { before, mock, test } from 'node:test'

import type * as AppProtocolModule from './app-protocol.ts'

let registeredSchemes: unknown[] = []
let appHandler: ((req: { url: string }) => Promise<Response>) | null = null
const fetchedUrls: string[] = []
let fetchBehavior: () => Promise<Response> = () =>
  Promise.resolve(new Response('ok', { status: 200 }))
let appProtocol: typeof AppProtocolModule

before(async () => {
  delete process.env.VITE_DEV_SERVER_URL
  mock.module('electron', {
    namedExports: {
      protocol: {
        registerSchemesAsPrivileged: (schemes: unknown[]) => {
          registeredSchemes = schemes
        },
        handle: (scheme: string, handler: (req: { url: string }) => Promise<Response>) => {
          if (scheme === 'app') appHandler = handler
        },
      },
      net: {
        fetch: (url: string) => {
          fetchedUrls.push(url)

          return fetchBehavior()
        },
      },
    },
  })
  appProtocol = await import('./app-protocol.ts')
})

test('registerAppScheme registers privileged app:// scheme with codeCache and stream', () => {
  const previous = process.env.MEXERICA_SKYBERGA_ENABLED

  try {
    delete process.env.MEXERICA_SKYBERGA_ENABLED
    appProtocol.registerAppScheme()
    assert.equal(registeredSchemes.length, process.platform === 'darwin' ? 2 : 1)
  } finally {
    if (previous !== undefined) process.env.MEXERICA_SKYBERGA_ENABLED = previous
  }
  const entry = registeredSchemes.find((s) => (s as { scheme: string }).scheme === 'app') as {
    scheme: string
    privileges: Record<string, boolean>
  }

  assert.equal(entry.scheme, 'app')
  assert.equal(entry.privileges.codeCache, true)
  assert.equal(entry.privileges.stream, true)
  assert.equal(entry.privileges.standard, true)
  assert.equal(entry.privileges.secure, true)
})

test('resolveAppAssetPath resolves valid paths and blocks traversal, siblings, backslashes, null bytes, non-app schemes, and bad encodings', () => {
  const distRoot = path.resolve('/srv/app/dist')

  assert.deepEqual(appProtocol.resolveAppAssetPath(distRoot, 'app://./'), {
    ok: true,
    filePath: path.join(distRoot, 'index.html'),
  })
  assert.deepEqual(appProtocol.resolveAppAssetPath(distRoot, 'app://-/index.html'), {
    ok: true,
    filePath: path.join(distRoot, 'index.html'),
  })
  assert.deepEqual(appProtocol.resolveAppAssetPath(distRoot, 'app://-/.'), {
    ok: true,
    filePath: path.join(distRoot, 'index.html'),
  })
  assert.deepEqual(appProtocol.resolveAppAssetPath(distRoot, 'app://-/assets/chunk%201.js?v=1'), {
    ok: true,
    filePath: path.join(distRoot, 'assets', 'chunk 1.js'),
  })
  assert.deepEqual(appProtocol.resolveAppAssetPath(distRoot, 'app://-/%2e%2e%2fpackage.json'), {
    ok: false,
    status: 403,
  })
  assert.deepEqual(
    appProtocol.resolveAppAssetPath(distRoot, 'app://-/%2e%2e%2f%2e%2e%2fetc/passwd'),
    { ok: false, status: 403 },
  )
  assert.deepEqual(appProtocol.resolveAppAssetPath(distRoot, 'app://-/../etc/passwd'), {
    ok: true,
    filePath: path.join(distRoot, 'etc', 'passwd'),
  })
  assert.deepEqual(
    appProtocol.resolveAppAssetPath(distRoot, 'app://-/%2e%2e%2fdist-evil/secret.txt'),
    { ok: false, status: 403 },
  )
  assert.deepEqual(appProtocol.resolveAppAssetPath(distRoot, 'app://-/%2e%2e%5cpackage.json'), {
    ok: false,
    status: 403,
  })
  assert.deepEqual(appProtocol.resolveAppAssetPath(distRoot, 'app://-/index.html%00.png'), {
    ok: false,
    status: 403,
  })
  assert.deepEqual(appProtocol.resolveAppAssetPath(distRoot, 'https://evil.com/index.html'), {
    ok: false,
    status: 400,
  })
  assert.deepEqual(appProtocol.resolveAppAssetPath(distRoot, 'file:///etc/passwd'), {
    ok: false,
    status: 400,
  })
  assert.deepEqual(appProtocol.resolveAppAssetPath(distRoot, 'app://-/%E0%A4%A'), {
    ok: false,
    status: 400,
  })
  assert.deepEqual(appProtocol.resolveAppAssetPath(distRoot, 'not-a-valid-url'), {
    ok: false,
    status: 400,
  })
})

test('registerAppProtocolHandler streams valid assets via net.fetch and rejects traversal, symlinks, directories, and non-app schemes without fetching', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mexerica-app-proto-unit-'))

  try {
    const distDir = path.join(tmpDir, 'dist')
    const assetsDir = path.join(distDir, 'assets')
    const evilDir = path.join(tmpDir, 'dist-evil')

    fs.mkdirSync(assetsDir, { recursive: true })
    fs.mkdirSync(evilDir, { recursive: true })
    fs.writeFileSync(path.join(distDir, 'index.html'), '<html>ok</html>')
    fs.writeFileSync(path.join(evilDir, 'secret.txt'), 'TOP_SECRET')
    fs.symlinkSync(path.join(evilDir, 'secret.txt'), path.join(distDir, 'escape-link.txt'))

    appProtocol.registerAppProtocolHandler(distDir)
    assert.ok(appHandler)

    fetchedUrls.length = 0
    fetchBehavior = () => Promise.resolve(new Response('<html>ok</html>', { status: 200 }))
    const okRes = await appHandler({ url: 'app://-/index.html' })

    assert.equal(okRes.status, 200)
    assert.equal(fetchedUrls.length, 1)
    assert.match(fetchedUrls[0], /^file:\/\/\/.*\/dist\/index\.html$/u)

    fetchedUrls.length = 0
    const traversalRes = await appHandler({ url: 'app://-/%2e%2e%2fdist-evil/secret.txt' })

    assert.equal(traversalRes.status, 403)
    assert.deepEqual(fetchedUrls, [])

    const symlinkRes = await appHandler({ url: 'app://-/escape-link.txt' })

    assert.equal(symlinkRes.status, 403)
    assert.deepEqual(fetchedUrls, [])

    const dirRes = await appHandler({ url: 'app://-/assets' })

    assert.equal(dirRes.status, 404)
    assert.deepEqual(fetchedUrls, [])

    const schemeRes = await appHandler({ url: 'https://evil.com/index.html' })

    assert.equal(schemeRes.status, 400)
    assert.deepEqual(fetchedUrls, [])

    const badEncodingRes = await appHandler({ url: 'app://-/%E0%A4%A' })

    assert.equal(badEncodingRes.status, 400)
    assert.deepEqual(fetchedUrls, [])

    const missingRes = await appHandler({ url: 'app://-/missing.js' })

    assert.equal(missingRes.status, 404)
    assert.deepEqual(fetchedUrls, [])
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
})

test('Skyberga adds only a secure, standard crop scheme when explicitly enabled', () => {
  appProtocol.registerAppScheme(true)
  assert.equal(registeredSchemes.length, 2)
  assert.deepEqual(
    registeredSchemes.find((s) => (s as { scheme: string }).scheme === 'skyberga-crop'),
    {
      scheme: 'skyberga-crop',
      privileges: { standard: true, secure: true },
    },
  )
  appProtocol.registerAppScheme(false)
  assert.equal(registeredSchemes.length, 1)
})
