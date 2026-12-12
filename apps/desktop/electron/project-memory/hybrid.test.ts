// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { DIMENSIONS } from '../../../backend/src/mexerica/memory-hybrid/rank.ts'

import { ProjectCatalog } from './catalog.ts'

import type { Encoder } from '../../../backend/src/mexerica/memory-hybrid/encoder.ts'
import type { TestContext } from 'node:test'

const question = 'Como desfazer uma compra?'
const refund = 'O cliente recebe um estorno integral.'
const secret = ['password', 'hidden-value'].join('=')
const vector = (cos: number) => [
  cos,
  Math.sqrt(1 - cos * cos),
  ...Array<number>(DIMENSIONS - 2).fill(0),
]

async function setup(t: TestContext) {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'mexerica-hybrid-')))

  t.after(() => rm(root, { recursive: true, force: true }))
  const site = path.join(root, 'site')
  const api = path.join(root, 'api')
  const dir = path.join(root, 'store')
  const docs = path.join(api, 'docs')
  const store = new ProjectCatalog(dir)
  const scope = {
    teamId: 'org',
    userId: 'owner',
    api: 'https://test',
    signal: new AbortController().signal,
  }
  const folders = [site, api]

  await mkdir(site)
  await mkdir(docs, { recursive: true })
  await writeFile(path.join(site, 'AGENTS.md'), 'Use testes locais.')
  await writeFile(path.join(api, 'CLAUDE.md'), 'Não transferir esta instrução.')
  await writeFile(path.join(docs, 'returns.md'), refund)
  await writeFile(path.join(docs, 'news.md'), 'Histórico de campanhas de marketing.')
  await writeFile(path.join(docs, 'tokenless.md'), secret)
  await store.authorizePicked(scope, folders)
  const project = (
    await store.change(scope, {
      kind: 'save',
      project: {
        id: '',
        revision: '',
        name: 'Titanos',
        folders,
        enabled: true,
        note: 'Observação privada',
        wikiId: '',
        personalId: '',
      },
    })
  ).projects[0]
  const calls: string[][] = []
  const encoder: Encoder = {
    encode: async (texts) => {
      calls.push(texts)

      return texts.map((value, i) => vector(i === 0 || value.includes('estorno') ? 1 : 0.54))
    },
    close() {},
  }
  const ask = (query = question, model?: Encoder) =>
    store.recall(
      scope,
      site,
      query,
      async () => [
        { path: 'Wiki/id', text: 'Compra na Wiki', hash: 'a' },
        { path: 'Personal/id', text: 'Compra em documento pessoal', hash: 'b' },
        { path: 'Shared-note-id', text: 'Informações de colegas', hash: 'c' },
      ],
      () => model,
    )

  return { site, docs, dir, store, scope, project, encoder, calls, ask }
}

test('eligible local text finds a paraphrase, without embedding Drive, settings, paths, rules or credentials', async (t) => {
  const { docs, dir, calls, encoder, ask } = await setup(t)
  const plain = await ask()

  assert.doesNotMatch(plain!, /estorno/)
  const text = await ask(question, encoder)

  assert.match(text!, /estorno integral/)
  assert.match(text!, /api\/docs\/returns\.md:1@/)
  assert.match(text!, /testes locais/)
  assert.match(text!, /Compra na Wiki/)
  assert.doesNotMatch(text!, /marketing|Não transferir|hidden-value/)
  assert.deepEqual(calls, [[question, 'Histórico de campanhas de marketing.', refund]])
  assert.doesNotMatch(
    await readFile(path.join(dir, (await readdir(dir))[0]), 'utf8'),
    /estorno|desfazer|vector/,
  )
  await rm(path.join(docs, 'returns.md'))
  assert.doesNotMatch((await ask(question, encoder))!, /estorno|marketing/)
})

test('literal identifiers, commands, sensitive queries and encoder failures preserve text-only results', async (t) => {
  const { calls, encoder, ask } = await setup(t)

  for (const q of ['ok', '/query', 'fix TCK-98', secret, 'Titanos'])
    assert.equal(await ask(q, encoder), await ask(q))
  assert.equal(calls.length, 0)
  const plain = await ask()

  for (const encode of [
    async () => {
      throw new Error('unavailable')
    },
    async () => [vector(1)],
    async () => [vector(1), vector(Number.NaN), vector(1)],
    async () => new Promise<number[][]>(() => {}),
  ]) {
    const result = await ask(question, { ...encoder, encode })

    assert.equal(result, plain)
  }
})

test('decisions and repository samples share a bounded batch and late results cannot bypass a disabled project', async (t) => {
  const { store, scope, project, docs, ask, encoder, calls } = await setup(t)
  const saved = (
    await store.change(scope, {
      kind: 'remember',
      id: project.id,
      revision: project.revision,
      sessionId: 's',
      messageId: 'm',
      text: 'Em caso de estorno aplicar a regra azul.',
    })
  ).projects[0]

  for (let i = 0; i < 20; i++)
    await writeFile(path.join(docs, `policy-${i}.md`), 'política '.repeat(130))
  const result = await ask(question, {
    ...encoder,
    encode: async (texts, timeout) => {
      const vectors = await encoder.encode(texts, timeout)

      await store.change(scope, { kind: 'save', project: { ...saved, enabled: false } })

      return vectors
    },
  })

  assert.equal(result, undefined)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].length, 16)
  assert.ok(calls[0].every((s) => s.length <= 1000))
  assert.ok(calls[0].includes(saved.decisions![0].text))
  assert.equal(await ask(question, encoder), undefined)
  assert.equal(calls.length, 1)
})

test('a relevant older private decision beats unrelated recent ones without moving the active rule', async (t) => {
  const { site, scope, store, project, encoder, calls, ask } = await setup(t)
  let current = project

  for (const [i, text] of [
    `Titanos exige estorno em sete dias. Consulte ${site}`,
    'Os testes ficam no diretório local.',
    'O site utiliza cores verdes.',
  ].entries()) {
    current = (
      await store.change(scope, {
        kind: 'remember',
        id: project.id,
        revision: current.revision,
        sessionId: 's',
        messageId: String(i),
        text,
      })
    ).projects[0]
  }
  assert.doesNotMatch((await ask())!, /sete dias/)
  const text = await ask(question, encoder)

  assert.match(text!, /sete dias/)
  assert.match(text!, /Use testes locais/)
  assert.equal(calls.length, 1)
  assert.ok(calls[0].includes('exige estorno em sete dias. Consulte'))
  assert.ok(calls[0].every((s) => !s.includes(site) && !s.includes(project.name)))
})
