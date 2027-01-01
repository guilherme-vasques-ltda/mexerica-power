const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { mkdtempSync, rmSync } = require('node:fs')
const { createServer } = require('node:http')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { app, session, WebContentsView } = require('electron')

const userData = mkdtempSync(join(tmpdir(), 'corner-cookie-probe-'))

app.setPath('userData', userData)
app.disableHardwareAcceleration()

app
  .whenReady()
  .then(async () => {
    const { readCornerCookies } =
      await import('../../../electron/main/mexerica/skyberga/corner-browser/cookie-reader.ts')
    const own = session.fromPartition(randomUUID(), { cache: false })
    const unrelated = session.fromPartition(randomUUID(), { cache: false })
    const expires = Date.now() / 1000 + 300
    const local = 'http://127.0.0.1'
    const top = (suffix) => `http://top-${suffix}.localhost:${server.address().port}/`
    const server = createServer((request, response) => {
      const target = new URL(`${request.url ?? '/'}`, local)

      response.setHeader('Content-Type', 'text/html')
      if (target.pathname === '/frame') {
        response.setHeader(
          'Set-Cookie',
          'probe-partitioned=fixture; Secure; SameSite=None; Partitioned; Max-Age=180; Path=/',
        )
        return response.end('Partitioned fixture')
      }
      const frame = `http://frame.localhost:${server.address().port}/frame`

      return response.end(
        `<iframe src="${frame}"></iframe><iframe credentialless src="${frame}"></iframe>`,
      )
    })
    const view = new WebContentsView({ webPreferences: { session: own, sandbox: true } })
    const page = view.webContents
    const fixture = (name) => ({
      name,
      value: 'fixture',
      url: 'https://example.org/',
      expirationDate: expires,
      secure: true,
    })
    let status = 1

    try {
      await new Promise((ready, reject) => {
        server.once('error', reject)
        server.listen(0, new URL(local).hostname, ready)
      })
      await own.cookies.set(fixture('own'))
      await own.cookies.set({ ...fixture('session-only'), expirationDate: undefined })
      await unrelated.cookies.set(fixture('unrelated'))
      await session.defaultSession.cookies.set(fixture('default'))
      await page.loadURL(top('one'))
      await page.loadURL(top('two'))
      assert.equal(own.storagePath, null)
      assert.ok((await own.cookies.get({ name: 'probe-partitioned' })).length >= 2)
      const { signal } = new AbortController()
      const stored = await readCornerCookies(own, signal)

      assert.deepEqual(
        stored?.map(({ name }) => name),
        ['own'],
      )
      assert.equal(await readCornerCookies(session.defaultSession, signal), null)
      process.stdout.write('Corner browser: five cookie isolation checks passed.\n')
      status = 0
    } catch {
      process.stderr.write('Corner browser: cookie isolation checks failed.\n')
    } finally {
      if (!page.isDestroyed()) page.close()
      server.closeAllConnections()
      server.close()
      await Promise.allSettled([
        own.clearData(),
        unrelated.clearData(),
        session.defaultSession.clearData(),
      ])
      rmSync(userData, { recursive: true, force: true })
      app.exit(status)
    }
  })
  .catch(() => {
    process.stderr.write('Corner browser: could not run the cookie probe.\n')
    app.exit(2)
  })
