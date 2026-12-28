import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { bookScript, shortBookScript } from './book.ts'
import { bind, openProject, packProject } from './media/project.ts'
import { materials, parseProduction, productionRequest } from './production.ts'

const skill = readFileSync(
  new URL(
    '../../../electron/mexerica/bot-packages/packages/mexerica-motion/skills/corte/SKILL.md',
    import.meta.url,
  ),
  'utf8',
)
const examples = skill.split('```mexerica-producao\n')

test('both book scores match the examples read by the Bot', () => {
  assert.deepEqual(JSON.parse(examples[2].split('\n```')[0]), bookScript())
  assert.deepEqual(JSON.parse(examples[3].split('\n```')[0]), shortBookScript())
})

for (const [source, times] of [
  [bookScript(), [0, 2.4, 5.4, 8.4, 11.4, 12.6, 15]],
  [shortBookScript(), [0, 1.2, 2.4, 4.4, 5.8, 6.6, 10]],
] as const) {
  test(`the ${source.segundos} second book keeps its timing and media in both formats`, async () => {
    for (const formato of ['9:16', '16:9']) {
      const plan = parseProduction({ ...source, formato })

      assert.equal(plan.segundos, times.at(-1))
      assert.deepEqual(
        plan.cenas.map((s) => [s.inicio, s.fim]),
        times.slice(1).map((t, i) => [times[i], t]),
      )
      assert.deepEqual(
        plan.faixas.map((f) => f.duracao),
        Array(3).fill(plan.segundos),
      )
      assert.equal(plan.formato, formato)
      assert.deepEqual(
        materials(plan).map((a) => a.id),
        ['foto1', 'foto2', 'foto3', 'logo', 'voz', 'musica', 'efeito'],
      )
      const files = bind(plan, new Map(), 'foto2', new Blob(['picture'], { type: 'image/jpeg' }))
      const project = await packProject({ plan, files })
      const opened = await openProject(new File([project], 'livraria.zip'))

      assert.deepEqual(opened.plan, plan)
      assert.equal(await opened.files.get('foto2')?.text(), 'picture')
      const ask = productionRequest('editar', plan, 'assinatura')
      const { projeto, mode } = JSON.parse(ask.slice(ask.indexOf('{')))

      assert.equal(mode, 'preview-only')
      assert.deepEqual(parseProduction(projeto), plan)
      assert.equal(ask.includes('picture'), false)
    }
  })
}

test('the short dialogue gives every scene a line and preserves the same scene IDs', () => {
  const score = shortBookScript()

  assert.ok(score.cenas.every((s) => s.fala && s.texto))
  assert.deepEqual(
    score.cenas.map((s) => s.id),
    bookScript().cenas.map((s) => s.id),
  )
  const altered = structuredClone(score)

  Object.assign(altered.cenas[3], { id: 'outro' })
  assert.throws(() => parseProduction(altered))
  const longer = structuredClone(score)

  Object.assign(longer.cenas[5], { fim: 11 })
  assert.throws(() => parseProduction({ ...longer, segundos: 11 }))
})

test('book art accepts only named scenes, supported colors, fonts and image slots', () => {
  const wrong = bookScript()

  Object.assign(wrong.cenas[4], { id: 'typo' })
  assert.throws(() => parseProduction(wrong))
  const story = bookScript()

  for (const field of [
    { papel: 'url(file)' },
    { tinta: '#ddd' },
    { fonte: 'Helvetica' },
    { nome: 'loja\n' },
  ]) {
    assert.throws(() => parseProduction({ ...story, marca: { ...story.marca, ...field } }))
  }
  story.cenas[5].ativos.push('foto2')
  assert.throws(() => parseProduction(story))
})

test('a general cut keeps the brand and per-scene intent without taking the bookshelf style', () => {
  const story = bookScript()
  const intent = { transicao: 'Corte na batida', prova: 'Livro entregue' }
  const general = {
    ...story,
    estilo: undefined,
    publico: 'Leitores',
    acao: 'Visitar a loja',
    cenas: story.cenas.map((c) => ({ ...c, ...intent })),
  }
  const plan = parseProduction(general)

  assert.deepEqual(plan.marca, story.marca)
  assert.equal(plan.estilo, undefined)
  assert.equal(plan.cenas[2].transicao, intent.transicao)
  assert.equal(plan.cenas[2].prova, intent.prova)
  assert.equal(plan.publico, general.publico)
  assert.equal(plan.acao, general.acao)
  assert.deepEqual(parseProduction(plan), plan)
})
