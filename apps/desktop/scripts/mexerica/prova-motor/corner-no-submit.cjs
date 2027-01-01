const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { mkdtempSync, rmSync } = require('node:fs')
const { createServer } = require('node:http')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { app, session, WebContentsView } = require('electron')

const userData = mkdtempSync(join(tmpdir(), 'corner-manual-bench-'))

app.setPath('userData', userData)

app
  .whenReady()
  .then(async () => {
    const { permitsModeRequest } =
      await import('../../../electron/main/mexerica/skyberga/corner-browser/request-mode.ts')
    const posts = []
    const server = createServer((request, response) => {
      if (request.method === 'POST') {
        posts.push(request.url)
        return response.destroy()
      }
      response.setHeader('Content-Type', 'text/html; charset=utf-8')
      response.end(
        '<form method="post" action="/lost"><input name="fixture" value="example"><button>Send</button></form>',
      )
    })

    await new Promise((ready, reject) => {
      server.once('error', reject)
      server.listen(0, 'localhost', ready)
    })
    const url = `http://localhost:${server.address().port}`
    const own = session.fromPartition(randomUUID(), { cache: false })
    const view = new WebContentsView({
      webPreferences: { session: own, sandbox: true, disableDialogs: true },
    })
    const page = view.webContents
    let passed = false

    own.webRequest.onBeforeRequest(({ method }, reply) =>
      reply({ cancel: !permitsModeRequest(false, method) }),
    )
    try {
      await page.loadURL(url)
      await page.executeJavaScript(`Promise.allSettled([
      fetch('/lost', { method: 'POST', body: 'fixture' }),
      new Promise((ok) => { navigator.sendBeacon('/lost', 'fixture'); setTimeout(ok, 100) }),
    ])`)
      await page.executeJavaScript(`document.querySelector('input').focus()`)
      page.sendInputEvent({ type: 'keyDown', keyCode: 'Return' })
      page.sendInputEvent({ type: 'keyUp', keyCode: 'Return' })
      await page
        .executeJavaScript(`document.querySelector('button').click()`)
        .catch(() => undefined)
      await new Promise((ready) => setTimeout(ready, 300))
      await page
        .loadURL(`${url}/lost`, {
          postData: [{ type: 'rawData', bytes: Buffer.from('fixture=one') }],
        })
        .catch(() => undefined)
      assert.deepEqual(posts, [])
      process.stdout.write('Corner browser: the server received zero automatic POST requests.\n')
      passed = true
    } finally {
      if (!page.isDestroyed()) page.close()
      server.closeAllConnections()
      server.close()
      rmSync(userData, { recursive: true, force: true })
      app.exit(passed ? 0 : 1)
    }
  })
  .catch(() => app.exit(2))
