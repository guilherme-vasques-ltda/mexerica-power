// The Motion engine sends to fal.ai through Mexerica with a pass, against a stand-in server.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, beforeEach, test } from 'node:test'
import { pathToFileURL } from 'node:url'

import { packageFiles } from './pack.ts'

type Summary = { id: string; envio: string; status: string; requestId?: string }
type Options = { key?: string; passe?: string; fetchImpl: typeof fetch }
type Engine = {
  pedir(file: string, approval: string | undefined, options: Options): Promise<Summary>
  acompanhar(file: string, action: string, options: Options): Promise<{ status: string }>
}
type Batch = {
  lote(
    file: string,
    approval: string | undefined,
    options: Options,
  ): Promise<{ id: string; status: string; envios: number; pedidos: Summary[] }>
}

const root = mkdtempSync(join(tmpdir(), 'motion-fal-'))
const motor = 'skills/estudio/motor/'

for (const [path, text] of Object.entries(packageFiles('mexerica-motion'))) {
  if (!path.startsWith(motor)) continue
  const file = join(root, 'motor', path.slice(motor.length))

  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, text)
}
const load = (name: string) => import(pathToFileURL(join(root, 'motor', name)).href)
const { pedir, acompanhar } = (await load('pedidos.mjs')) as Engine
const { lote } = (await load('lote.mjs')) as Batch

after(() => rmSync(root, { recursive: true, force: true }))

const BASE = 'https://api.example.test/mexerica-fal/queue'
const TOKEN = 'a'.repeat(43)
const passe = `${BASE}#${TOKEN}`
const REQUEST = { kind: 'video', model: 'ltx', prompt: 'A paper bird', seconds: 6, aspect: '9:16' }
const ID = 'request-12345'
const APP = 'fal-ai/ltx-2.3'

let calls: { url: string; init: RequestInit }[] = []
let digests: string[] = []
let state = 'approved'
/** Runs as the server is shown a request. */
let shown = () => {}
let refused: { status: number; code: string } | null = null
let dir = ''

const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
const fetchImpl = (async (url: string, init: RequestInit) => {
  calls.push({ url, init })
  if (refused)
    return reply(refused.status, { error: { code: refused.code, message: 'Said by the server' } })
  if (url === `${BASE}/pass`) return reply(200, { digests, state })
  if (url.startsWith(`${BASE}/pass/`)) {
    shown()

    return reply(200, { shown: true })
  }
  const at = `https://queue.fal.run/${APP}/requests/${ID}`

  if (init.method === 'POST')
    return reply(200, {
      request_id: ID,
      response_url: at,
      status_url: `${at}/status`,
      cancel_url: `${at}/cancel`,
    })

  return reply(200, { status: 'IN_QUEUE' })
}) as typeof fetch

beforeEach(() => {
  calls = []
  digests = []
  state = 'approved'
  shown = () => {}
  refused = null
  dir = mkdtempSync(join(root, 'filme-'))
  writeFileSync(join(dir, 'tomada.json'), JSON.stringify(REQUEST))
})
const file = () => join(dir, 'tomada.json')
const receipts = () => readdirSync(dir).filter((name) => /^(?:pedido|lote)-/u.test(name))

test('a request goes through Mexerica with the pass, and its digest covers what is sent', async () => {
  const preview = await pedir(file(), undefined, { passe, fetchImpl })

  assert.equal(calls.length, 0)
  digests = [preview.envio]
  assert.equal((await pedir(file(), preview.id, { passe, fetchImpl })).status, 'waiting')
  const sent = calls.at(-1)!
  const endpoint = sent.url.slice(BASE.length + 1)

  assert.equal(endpoint, `${APP}/text-to-video/fast`)
  assert.equal(
    preview.envio,
    createHash('sha256')
      .update(`${endpoint}\n${String(sent.init.body)}`)
      .digest('hex'),
  )
  assert.equal((sent.init.headers as Record<string, string>).Authorization, `Key ${TOKEN}`)
  const receipt = join(dir, `pedido-${preview.id}.json`)

  assert.doesNotMatch(readFileSync(receipt, 'utf8'), new RegExp(TOKEN, 'u'))
  assert.equal((await acompanhar(receipt, 'consultar', { passe, fetchImpl })).status, 'waiting')
  assert.equal(calls.at(-1)!.url, `${BASE}/${APP}/requests/${ID}/status`)
  assert.ok(calls.every(({ url }) => url.startsWith(BASE)))
})

test('a pass that expired or is for something else leaves no receipt in doubt', async () => {
  const { id } = await pedir(file(), undefined, { passe, fetchImpl })

  await assert.rejects(pedir(file(), id, { passe, fetchImpl }), /não cobre/u)
  refused = { status: 401, code: 'fal_pass_invalid' }
  await assert.rejects(pedir(file(), id, { passe, fetchImpl }), /fal_pass_invalid/u)
  for (const bad of ['x', `http://example.test/q#${TOKEN}`, `${BASE}#short`])
    await assert.rejects(pedir(file(), id, { passe: bad, fetchImpl }), /inválido/u)
  assert.deepEqual(receipts(), [])
  assert.ok(calls.every(({ init }) => init.method !== 'POST'))
})

test('until the person approves, a request is only shown on the card', async () => {
  const { id, envio } = await pedir(file(), undefined, { passe, fetchImpl })

  digests = [envio]
  state = 'waiting'
  assert.equal((await pedir(file(), id, { passe, fetchImpl })).status, 'aguardando-aprovacao')
  assert.equal(calls.at(-1)!.url, `${BASE}/pass/${APP}/text-to-video/fast`)
  const body = calls.at(-1)!.init.body

  assert.deepEqual(receipts(), [])
  state = 'refused'
  await assert.rejects(pedir(file(), id, { passe, fetchImpl }), /recusado/u)
  assert.deepEqual(receipts(), [])
  state = 'approved'
  assert.equal((await pedir(file(), id, { passe, fetchImpl })).status, 'waiting')
  assert.equal(calls.at(-1)!.url, `${BASE}/${APP}/text-to-video/fast`)
  assert.equal(calls.at(-1)!.init.body, body)
})

test('a key of the person’s own still goes straight to fal.ai', async () => {
  const { id } = await pedir(file(), undefined, { key: 'own-key', fetchImpl })

  await pedir(file(), id, { key: 'own-key', fetchImpl })
  assert.deepEqual(
    calls.map(({ url }) => url),
    [`https://queue.fal.run/${APP}/text-to-video/fast`],
  )
})

test('a batch checks the pass before it writes anything, then sends each request once', async () => {
  const briefing = join(dir, 'briefing.json')
  const { kind, model, prompt, seconds, aspect } = REQUEST

  writeFileSync(
    briefing,
    JSON.stringify({
      objetivo: 'Mostrar o pássaro de papel.',
      publico: 'Leitores',
      formato: '9:16',
      segundos: 6,
      acao: 'Abra o livro.',
      direcao: 'O papel vira voo.',
      referencias: [],
      catalogo: [{ id: 'ltx', tipo: 'video', disponivel: true, verificado: true }],
      ativos: [
        {
          id: 'voo',
          tipo: 'video',
          modo: 'gerar',
          descricao: 'Pássaro',
          duracao: 6,
          modelo: 'ltx',
          custo: { valor: 1, unidade: 'USD' },
          depende: [],
          pedido: { kind, model, prompt, seconds, aspect },
        },
      ],
      cenas: [
        {
          id: 'c1',
          inicio: 0,
          fim: 6,
          objetivo: 'Voo',
          visual: 'O pássaro abre as asas.',
          ativos: ['voo'],
          prova: true,
        },
      ],
    }),
  )
  const preview = await lote(briefing, undefined, { passe, fetchImpl })

  assert.equal(calls.length, 0)
  await assert.rejects(lote(briefing, preview.id, { passe, fetchImpl }), /não cobre/u)
  assert.deepEqual(receipts(), [])
  digests = preview.pedidos.map(({ envio }) => envio)
  state = 'waiting'
  // The approval arrives while the batch is still being shown: only the next run sends.
  shown = () => {
    state = 'approved'
  }
  const first = await lote(briefing, preview.id, { passe, fetchImpl })

  assert.deepEqual([first.status, first.envios], ['aguardando-aprovacao', 0])
  assert.deepEqual(receipts(), [])
  const sent = await lote(briefing, preview.id, { passe, fetchImpl })

  assert.deepEqual([sent.status, sent.envios], ['aguardando', 1])
  await lote(briefing, preview.id, { passe, fetchImpl })
  const posts = calls.filter(({ init }) => init.method === 'POST').map(({ url }) => url)

  assert.deepEqual(
    posts.map((url) => url.startsWith(`${BASE}/pass/`)),
    [true, false],
  )
})
