const { app, BrowserWindow, session } = require('electron')
const { createServer } = require('node:http')
const { readFile, writeFile, mkdir } = require('node:fs/promises')
const { mkdtempSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { extname, join, resolve, sep } = require('node:path')
const assert = require('node:assert/strict')

const [assets, output] = process.argv.slice(-2).map((value) => resolve(value))
const types = {
  '.html': 'text/html',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
}
app.setPath('userData', mkdtempSync(join(tmpdir(), 'mexerica-review-five-')))
app.commandLine.appendSwitch('disable-background-networking')
app.commandLine.appendSwitch('disable-component-update')

const server = createServer(async (request, response) => {
  const url = new URL(request.url, 'http://localhost')
  const path = resolve(assets, `.${url.pathname === '/' ? '/index.html' : url.pathname}`)

  if (!path.startsWith(assets + sep)) return response.writeHead(403).end()
  try {
    const body = await readFile(path)

    response.writeHead(200, { 'Content-Type': types[extname(path)] ?? 'application/octet-stream' })
    response.end(body)
  } catch {
    response.writeHead(404).end()
  }
})
const variants = [
  ['pt-BR', 'light'],
  ['pt-BR', 'dark'],
  ['ur', 'light'],
  ['ur', 'dark'],
]

async function run() {
  await mkdir(output, { recursive: true })
  await new Promise((ready) => server.listen(0, '127.0.0.1', ready))
  const origin = `http://127.0.0.1:${server.address().port}`
  const testSession = session.fromPartition('proof-five')

  testSession.webRequest.onBeforeRequest((details, reply) =>
    reply({ cancel: !details.url.startsWith(`${origin}/`) && !/^(data|blob):/.test(details.url) }),
  )
  const captures = []
  const results = []
  const win = new BrowserWindow({
    width: 1160,
    height: 900,
    webPreferences: { session: testSession, sandbox: true },
  })

  let opening
  win.webContents.setWindowOpenHandler(({ url }) => {
    opening = url

    return { action: 'deny' }
  })
  for (let round = 1; round <= 10; round++) {
    const variant = Math.floor((round - 1) / 2) % variants.length
    const [locale, theme] = variants[variant]
    const query = new URLSearchParams({ locale, theme, round: String(round) })

    opening = undefined
    await win.loadURL(`${origin}/?${query}`)
    try {
      const result = await win.webContents.executeJavaScript(`(async () => {
        for (let i = 0; i < 120 && !window.runProof; i++) await new Promise((r) => setTimeout(r, 50))
        if (!window.runProof) throw new Error('The test renderer did not start')
        return window.runProof()
      })()`)

      assert.equal(opening, result.reviewUrl, 'The native window opened a different review')
      if (round <= 8) {
        const file = `${process.platform}-${theme}-${locale}-${round}.png`

        await writeFile(join(output, file), (await win.webContents.capturePage()).toPNG())
        captures.push(file)
        if (round % 2 === 1) {
          await win.webContents.executeJavaScript('window.showModelProof()')
          const picker = `${process.platform}-${theme}-${locale}-model.png`

          await writeFile(join(output, picker), (await win.webContents.capturePage()).toPNG())
          captures.push(picker)
        }
      }
      results.push({ round, locale, theme, ...result })
    } catch (error) {
      results.push({ round, locale, theme, failure: String(error) })
    }
  }
  await writeFile(
    join(output, `${process.platform}.json`),
    `${JSON.stringify(
      {
        sha: process.env.PROOF_COMMIT,
        platform: process.platform,
        electron: process.versions.electron,
        results,
        captures,
      },
      null,
      2,
    )}\n`,
  )
  win.destroy()
  return results.every((result) => !result.failure) ? 0 : 1
}

app
  .whenReady()
  .then(run)
  .then(
    (status) => {
      server.close()
      app.exit(status)
    },
    (error) => {
      console.error(error)
      server.close()
      app.exit(1)
    },
  )
