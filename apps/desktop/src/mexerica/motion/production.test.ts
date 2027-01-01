import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { strToU8, zipSync } from 'fflate'

import { bind, packProject, openProject } from './media/project.ts'
import { parseProduction, readProduction, productionRequest, materials } from './production.ts'
import { productionDraft } from './productionDraft.ts'

import type { AgentPersistedMessage } from '../../api/agent-types'

const source = readFileSync(
  new URL(
    '../../../electron/mexerica/bot-packages/packages/mexerica-motion/skills/corte/SKILL.md',
    import.meta.url,
  ),
  'utf8',
)
const block = source.split('```mexerica-producao\n')[1].split('\n```')[0]
const text = 'Proposta\n```mexerica-producao\n' + block + '\n```'
const base = parseProduction(JSON.parse(block))
const sender = { id: 'bot', type: 'agent' }
const message = { id: 'post', metadata: { sender } } as AgentPersistedMessage

test('shipped proposal is editable only for the installed sender and finished posts', () => {
  assert.equal(base.estilo, 'tipografia')
  assert.equal(readProduction(message, 'bot', text)?.plan.cenas.length, 4)
  assert.equal(readProduction(message, 'other', text), null)
  assert.equal(readProduction({ ...message, stoppedByUser: true }, 'bot', text), null)
  assert.equal(
    readProduction(
      {
        ...message,
        metadata: {
          ...message.metadata!,
          sender: { ...sender, type: 'user', displayName: 'Human' },
        },
      },
      'bot',
      text,
    ),
    null,
  )
  assert.equal(readProduction(message, 'bot', text.slice(0, -2)), null)
})
test('a request for a general project folds and keeps what the person added', () => {
  const scene = base.cenas[0].id
  const request = productionRequest('editar', base, scene)
  const view = productionDraft(request + '\nMais devagar.')

  assert.equal(view?.header, request)
  assert.equal(view?.scene, scene)
  assert.equal(view?.description, 'Mais devagar.')
  assert.equal(productionDraft(productionRequest('voz', base, scene))?.command, 'voz')
  for (const other of [
    request + ' mais texto',
    'Veja: ' + request,
    request.slice(0, -1),
    request.replace('preview-only', 'execute'),
    productionRequest('editar', base, 'outra'),
    '/editar {"a":1,"b":"preview-only"}',
  ])
    assert.equal(productionDraft(other), undefined)
})
test('reject invalid timelines, unknown sources, missing numeric values and long media', () => {
  for (const input of [
    { ...base, estilo: 'dados' },
    { ...base, estilo: 'loop' },
    { ...base, estilo: 'pulso' },
    { ...base, formato: '4:3' },
    { ...base, segundos: 35 },
    { ...base, cenas: base.cenas.slice(1) },
    { ...base, ativos: [] },
    { ...base, faixas: [{ id: 'letras', inicio: 0, duracao: 2 }] },
  ])
    assert.throws(() => parseProduction(input))
  const data = { ...base, estilo: 'dados', cenas: base.cenas.map((s, i) => ({ ...s, valor: i })) }

  assert.equal(parseProduction(data).cenas[0].valor, 0)
  assert.equal(
    parseProduction({ ...base, estilo: 'loop', cenas: [{ ...base.cenas[0], fim: 6 }] }).estilo,
    'loop',
  )
})
test('draft cannot relay a local path, media payload, or permission', () => {
  const draft = productionRequest(
    'editar',
    {
      ...base,
      ...{ permissao: true, arquivo: 'privado.mp4' },
      ativos: base.ativos.map((a) => ({ ...a, arquivo: 'secreto.jpg', pedido: 'privado' })),
    },
    'pecas',
  )

  assert.ok(draft.startsWith('/editar '))
  assert.match(draft, /preview-only/u)
  assert.doesNotMatch(draft, /privado|permissao|secreto/u)
})
test('two shots share one video, one voice and survive the portable round trip', async () => {
  const plan = parseProduction({
    ...base,
    estilo: undefined,
    faixas: undefined,
    ativos: [
      { id: 'clipe', tipo: 'video' },
      { id: 'som', tipo: 'voz', duracao: 2 },
    ],
    cenas: base.cenas.map((s, i) => ({ ...s, ativos: i < 2 ? ['clipe', 'som'] : [] })),
  })

  assert.equal(materials(plan).length, 2)
  assert.equal(plan.faixas[0].duracao, 2)
  const video = new Blob(['video'], { type: 'video/mp4' })
  const voice = new Blob(['voice'], { type: 'audio/mpeg' })
  const files = bind(plan, bind(plan, new Map(), 'clipe', video), 'som', voice)

  assert.throws(() => bind(plan, files, 'som', video))
  const zip = await packProject({ plan, files })
  const loaded = await openProject(new File([zip], 'teste.zip'))

  assert.equal(await loaded.files.get('clipe')?.text(), 'video')
  assert.equal(await loaded.files.get('som')?.text(), 'voice')
  assert.equal(loaded.plan.cenas[1].texto, plan.cenas[1].texto)
})
test('reject archive entries outside the small fixed media namespace', async () => {
  for (const extra of ['media/../audio.mp3', 'script.js', 'media/foto.svg', 'media/extrato.mp4']) {
    const bytes = zipSync({ 'projeto.json': strToU8(block), [extra]: strToU8('x') }, { level: 0 })

    await assert.rejects(openProject(new File([new Uint8Array(bytes)], 'teste.zip')))
  }
})
