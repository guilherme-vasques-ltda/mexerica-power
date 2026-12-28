import assert from 'node:assert/strict'
import test from 'node:test'

import { bookScript } from './book.ts'
import { compactLaunch, launchPlan } from './launch.ts'
import { parseProduction, readProduction } from './production.ts'
import { applyChanges, moveReply, reuse, reviewChanges } from './revision.ts'

import type { AgentPersistedMessage } from '../../api/agent-types'

const message = {
  id: 'offer',
  metadata: { sender: { id: 'bot', type: 'agent' } },
} as AgentPersistedMessage
const proposal = (data: unknown) => {
  const offer = readProduction(
    message,
    'bot',
    ['```mexerica-producao', JSON.stringify(data), '```'].join('\n'),
  )

  assert.ok(offer)

  return offer
}
const live = {
  plan: launchPlan({
    estilo: 'lancamento',
    formato: '16:9',
    evento: { nome: 'Festival das Flores', local: 'Parque do Norte' },
    textos: { assinatura: 'Vem fazer parte.' },
    volumes: { voz: 0, musica: 0.4 },
  }),
  files: new Map([['voz', new Blob(['fala'])]]),
}

test('launch proposals only change supplied fields, protect manual edits and keep local sound', () => {
  const update = proposal({ estilo: 'lancamento', textos: { assinatura: 'Vem pro Mexerica.' } })
  const changes = reviewChanges(live, update)

  assert.ok(changes)
  assert.deepEqual(
    changes.map((c) => c.id),
    ['scene:assinatura'],
  )
  const result = applyChanges(live, changes)

  assert.equal(result.plan.formato, '16:9')
  assert.deepEqual(result.plan.evento, live.plan.evento)
  assert.deepEqual(result.plan.cenas.slice(0, -1), live.plan.cenas.slice(0, -1))
  assert.equal(result.plan.cenas.at(-1)?.texto, 'Vem pro Mexerica.')
  assert.deepEqual(result.plan.faixas, live.plan.faixas)
  assert.equal(result.files.get('voz'), live.files.get('voz'))
  assert.equal(live.plan.cenas.at(-1)?.texto, 'Vem fazer parte.')
})

test('a stale full script does not opt the user into changes they did not request', () => {
  const base = launchPlan()
  const stale = compactLaunch(base)

  stale.textos.assinatura = 'Escolha seu time.'
  const changes = reviewChanges(live, proposal(stale), base)

  assert.ok(changes)
  assert.deepEqual(
    changes.filter((c) => c.suggested).map((c) => c.id),
    ['scene:assinatura'],
  )
  const selected = applyChanges(
    live,
    changes.filter((c) => c.suggested),
  )

  assert.equal(selected.plan.formato, '16:9')
  assert.deepEqual(selected.plan.evento, live.plan.evento)
  assert.equal(selected.plan.cenas[4].texto, 'Parque do Norte')
  assert.equal(selected.plan.cenas.at(-1)?.texto, 'Escolha seu time.')
  const full = applyChanges(live, changes)

  assert.equal(full.plan.formato, '9:16')
  assert.equal(full.plan.cenas[4].texto, 'Na Praça do Sol!')
})

test('custom location text stays in sync and long replies fit', () => {
  const local = {
    ...live,
    plan: launchPlan({
      estilo: 'lancamento',
      evento: { local: 'Praça das Flores' },
      textos: { resposta: 'Na Praça das Flores!' },
    }),
  }
  const updated = proposal({ estilo: 'lancamento', evento: { local: 'Largo do Café' } })
  const changes = reviewChanges(local, updated)

  assert.ok(changes)
  const result = applyChanges(local, changes)

  assert.equal(result.plan.evento?.local, 'Largo do Café')
  assert.equal(result.plan.cenas[4].texto, 'Largo do Café')
  assert.equal(moveReply('Vai ser lá em São!', 'São', 'Centro das Flores'), 'Centro das Flores')
  assert.equal(moveReply('Entro pela outra porta', 'Onde', 'Ali'), 'Entro pela outra porta')
})

const short = {
  objetivo: 'Mostre a oferta',
  formato: '9:16',
  segundos: 6,
  ativos: [
    { id: 'foto', tipo: 'imagem', descricao: 'Entrada' },
    { id: 'voz', tipo: 'voz' },
  ],
  cenas: [
    {
      id: 'antes',
      inicio: 0,
      fim: 3,
      objetivo: 'Mostrar',
      texto: 'Primeiro',
      ativos: ['foto', 'voz'],
    },
    { id: 'fim', inicio: 3, fim: 6, objetivo: 'Fechar', texto: 'Último', ativos: ['voz'] },
  ],
}

test('selecting just one general scene preserves other changes, reference files and levels', () => {
  const original = {
    plan: parseProduction(short),
    levels: new Map([['voz', 0]]),
    files: new Map([['foto', new Blob(['foto'])]]),
  }
  const script = structuredClone(short)

  script.ativos[0].descricao = 'Vista frontal'
  script.cenas[0].texto = 'Outro começo'
  script.cenas[1].texto = 'Outro fim'
  const changes = reviewChanges(original, proposal(script), original.plan)

  assert.ok(changes)
  const selected = applyChanges(
    original,
    changes.filter((c) => c.id === 'scene:fim'),
  )

  assert.deepEqual(
    selected.plan.cenas.map((c) => c.texto),
    ['Primeiro', 'Outro fim'],
  )
  assert.equal(selected.levels?.get('voz'), 0)
  assert.equal(selected.plan.ativos[0].descricao, 'Entrada')
  const all = applyChanges(original, changes)

  assert.equal(all.plan.ativos[0].descricao, 'Vista frontal')
  assert.equal(all.files.get('foto'), original.files.get('foto'))
  assert.equal(reviewChanges(original, proposal(compactLaunch(live.plan))), null)
  assert.equal(reuse(live.plan, original).files.size, 0)
})

test('a revised book voice line keeps the current brand, format and manually edited titles', () => {
  const original = parseProduction(bookScript())
  const script = bookScript()
  const book = structuredClone(original)

  assert.ok(book.marca)
  book.marca.nome = 'Flor de Papel'
  book.formato = '16:9'
  book.cenas[0].texto = 'Cadê o livro?'
  book.cenas[5].texto = 'Sábado, às 11h'
  Reflect.deleteProperty(script.cenas[0], 'texto')
  Object.assign(script.cenas[5], { fala: 'No sábado. Esperamos você.' })
  const current = { plan: book, files: new Map<string, Blob>() }
  const changes = reviewChanges(current, proposal(script), original)

  assert.ok(changes)
  assert.equal(
    changes.some((c) => c.id.startsWith('scene:vao')),
    false,
  )
  const selected = changes.filter((c) => c.suggested)

  assert.deepEqual(
    selected.map((c) => c.id),
    ['scene:assinatura'],
  )
  const updated = applyChanges(current, selected)

  assert.deepEqual(updated.plan.marca, book.marca)
  assert.equal(updated.plan.formato, book.formato)
  assert.equal(updated.plan.cenas[0].texto, book.cenas[0].texto)
  assert.equal(updated.plan.cenas[5].texto, book.cenas[5].texto)
  assert.equal(updated.plan.cenas[5].fala, script.cenas[5].fala)
})

test('a brand rename leaves local colors and the selected font alone', () => {
  const script = bookScript()
  const base = parseProduction(script)
  const project = structuredClone(base)

  assert.ok(project.marca)
  project.marca.tinta = '#456789'
  project.marca.fonte = 'sem-serifa'
  script.marca.nome = 'Papel de Sol'
  const current = { plan: project, files: new Map<string, Blob>() }
  const changes = reviewChanges(current, proposal(script), base)

  assert.ok(changes)
  const chosen = changes.filter((c) => c.suggested)

  assert.deepEqual(
    chosen.map((c) => c.id),
    ['marca:nome'],
  )
  const updated = applyChanges(current, chosen)

  assert.deepEqual(updated.plan.marca, { ...project.marca, nome: script.marca.nome })
})
