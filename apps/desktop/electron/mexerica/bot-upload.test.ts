import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { after, mock, test } from 'node:test'

import type { AddressInfo } from 'node:net'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bot-upload-'))

process.env.NUPHOS_CLI_CONFIG = path.join(dir, 'cli.yaml')
mock.module('../analytics.ts', { namedExports: { captureMain: mock.fn() } })

const { contentTypeOf, uploadBotFile } = await import('./bot-upload.ts')

type Received = { method?: string; url?: string; type?: string; length?: string; body: string }
const received: Received[] = []
let refuse = false
const server = http.createServer((req, res) => {
  const chunks: Buffer[] = []

  req.on('data', (chunk: Buffer) => chunks.push(chunk))
  req.on('end', () => {
    received.push({
      method: req.method,
      url: req.url,
      type: req.headers['content-type'],
      length: req.headers['content-length'],
      body: Buffer.concat(chunks).toString('utf8'),
    })
    if (refuse) {
      res.writeHead(413, { 'content-type': 'application/json' })
      res.end(
        JSON.stringify({ error: { code: 'storage_file_too_large', message: 'Grande demais' } }),
      )

      return
    }
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ file: { id: 'f1' } }))
  })
})

await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`

after(() => {
  server.close()
  fs.rmSync(dir, { recursive: true, force: true })
})

const account = {
  epoch: 1,
  api: base,
  token: 'token',
  userId: 'user',
  signal: new AbortController().signal,
}
const note = path.join(dir, 'Relatório de dezembro.pdf')

fs.writeFileSync(note, 'conteúdo do relatório')
const size = fs.statSync(note).size

function slot(url: string) {
  const asked: unknown[] = []
  const open = async (file: {
    folder: string
    name: string
    size: number
    contentType: string
  }) => {
    asked.push(file)

    return { name: 'Relatório de dezembro.pdf', url }
  }

  return { asked, open }
}

test('the file streams from disk to the signed link, in the folder that is open', async () => {
  received.length = 0
  refuse = false
  const { asked, open } = slot(`${base}/mexerica-storage/objects/ticket-1`)
  const name = await uploadBotFile(account, open, 'recebidos', note)

  assert.equal(name, 'Relatório de dezembro.pdf')
  assert.deepEqual(asked, [
    {
      folder: 'recebidos',
      name: 'Relatório de dezembro.pdf',
      size,
      contentType: 'application/pdf',
    },
  ])
  assert.deepEqual(received, [
    {
      method: 'PUT',
      url: '/mexerica-storage/objects/ticket-1',
      type: 'application/pdf',
      length: String(size),
      body: 'conteúdo do relatório',
    },
  ])
})

test("the server's refusal of the bytes comes back with its code and plain message", async () => {
  refuse = true
  const { open } = slot(`${base}/mexerica-storage/objects/ticket-2`)

  await assert.rejects(
    uploadBotFile(account, open, 'recebidos', note),
    (error: Error & { code?: string; status?: number }) =>
      error.code === 'storage_file_too_large' &&
      error.status === 413 &&
      error.message.includes('Grande demais'),
  )
  refuse = false
})

test('a file goes with the type its extension names, or as plain bytes', () => {
  assert.equal(contentTypeOf('/x/foto.JPG'), 'image/jpeg')
  assert.equal(contentTypeOf('/x/planilha.xlsx').includes('spreadsheetml'), true)
  assert.equal(contentTypeOf('/x/sem-extensao'), 'application/octet-stream')
})
