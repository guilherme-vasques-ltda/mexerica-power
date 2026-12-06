import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { after, mock, test } from 'node:test'

import type { AddressInfo } from 'node:net'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bot-download-'))

process.env.NUPHOS_CLI_CONFIG = path.join(dir, 'cli.yaml')
mock.module('../analytics.ts', { namedExports: { captureMain: mock.fn() } })

const { AccountChangedError } = await import('../auth-session.ts')
const { readDownload, saveDownload } = await import('./bot-download.ts')

let sent: (() => void) | undefined
const server = http.createServer((_req, res) => {
  res.writeHead(200, { 'content-length': '10' })
  res.write('first')
  sent?.()
  setTimeout(() => res.end('-rest'), 50)
})

await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
const whole = http.createServer((_req, res) => res.end('bytes'))

await new Promise<void>((resolve) => whole.listen(0, '127.0.0.1', resolve))
const wholeBase = `http://127.0.0.1:${(whole.address() as AddressInfo).port}`

after(() => {
  server.closeAllConnections()
  server.close()
  whole.close()
  fs.rmSync(dir, { recursive: true, force: true })
})

function account() {
  const controller = new AbortController()
  const context = {
    epoch: 1,
    api: base,
    token: 'token',
    userId: 'user',
    signal: controller.signal,
  }

  return { context, change: () => controller.abort(new AccountChangedError()) }
}

test('a download publishes the whole file, private, as the account that asked', async () => {
  const destination = path.join(dir, 'nota.pdf')

  await saveDownload(account().context, `${wholeBase}/ok`, destination)

  assert.equal(fs.readFileSync(destination, 'utf8'), 'bytes')
  if (process.platform !== 'win32') assert.equal(fs.statSync(destination).mode & 0o777, 0o600)
  assert.deepEqual(
    fs.readdirSync(dir).filter((name) => name.includes('.partial')),
    [],
  )
})

test('signing out or switching account mid-download cancels it and leaves nothing', async () => {
  const folder = fs.mkdtempSync(path.join(dir, 'troca-'))
  const destination = path.join(folder, 'relatorio.pdf')
  const { context, change } = account()

  sent = change
  await assert.rejects(saveDownload(context, `${base}/slow`, destination), AccountChangedError)
  sent = undefined

  assert.deepEqual(fs.readdirSync(folder), [])
})

test('an account that already changed never asks for the bytes', async () => {
  const folder = fs.mkdtempSync(path.join(dir, 'antes-'))
  const { context, change } = account()

  change()
  await assert.rejects(
    saveDownload(context, `${wholeBase}/ok`, path.join(folder, 'a.pdf')),
    AccountChangedError,
  )
  assert.deepEqual(fs.readdirSync(folder), [])
})

test('a media read into the app comes whole, and only up to its limit', async () => {
  const bytes = await readDownload(account().context, `${wholeBase}/ok`, 10)

  assert.equal(new TextDecoder().decode(bytes ?? new Uint8Array()), 'bytes')
  assert.equal(await readDownload(account().context, `${wholeBase}/ok`, 4), null)
  const chunked = http.createServer((_req, res) => {
    res.write('first')
    res.end('-rest')
  })

  await new Promise<void>((resolve) => chunked.listen(0, '127.0.0.1', resolve))
  const at = `http://127.0.0.1:${(chunked.address() as AddressInfo).port}/ok`

  try {
    assert.equal(await readDownload(account().context, at, 7), null)
  } finally {
    chunked.close()
  }
})

test('signing out mid-read drops the media bytes', async () => {
  const { context, change } = account()

  sent = change
  await assert.rejects(readDownload(context, `${base}/slow`, 100), AccountChangedError)
  sent = undefined
})
