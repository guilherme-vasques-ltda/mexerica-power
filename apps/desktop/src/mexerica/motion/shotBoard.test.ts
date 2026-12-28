import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { openProject, packProject } from './media/project.ts'
import { parseProduction, productionRequest } from './production.ts'
import { poses, revealFraction } from './shotBoard.ts'
import { applyChanges, reviewChanges } from './revision.ts'
import { reading } from './phrasing.ts'

const skill = (name: string) =>
  readFileSync(
    new URL(
      '../../../electron/mexerica/bot-packages/packages/mexerica-motion/skills/' +
        name +
        '/SKILL.md',
      import.meta.url,
    ),
    'utf8',
  )

test('the storyboard demo opens, reveals the answer and keeps both shot cards in a ZIP', async () => {
  const source = skill('storyboard').split('```mexerica-producao\n')[1]!.split('\n```')[0]!
  const plan = parseProduction(JSON.parse(source))

  assert.deepEqual(
    plan.cenas.map((scene) => poses(scene).slice(1)),
    [
      [36, 71],
      [81, 119],
    ],
  )
  const shot = plan.cenas[1]!

  assert.equal(revealFraction(shot, 72 / 30), 0)
  assert.equal(revealFraction(shot, 81 / 30), 1)
  const zip = await packProject({ plan, files: new Map() })
  const reopened = await openProject(new File([zip], 'demo.zip'))

  assert.deepEqual(reopened.plan.cenas, plan.cenas)
  assert.equal(reopened.files.size, 0)
})

test('the SAMBA shot note from the launch guide is a valid compact change', () => {
  const change = skill('lancamento').match(/`(\{"estilo":"samba","fichas":[^`]+\})`/u)

  assert.ok(change?.[1])
  const plan = parseProduction(JSON.parse(change[1]))

  assert.deepEqual(
    plan.cenas.filter((shot) => shot.ficha).map((shot) => shot.id),
    ['plano06'],
  )
})

const sample = {
  objetivo: 'Pedido',
  formato: '9:16',
  segundos: 3,
  ativos: [],
  cenas: [
    { id: 'a', inicio: 0, fim: 1.6, objetivo: 'Cliente', texto: '300', ativos: [] },
    {
      id: 'b',
      inicio: 1.6,
      fim: 2.9,
      objetivo: 'Prazo',
      texto: '300 CAMISETAS PRA HOJE?',
      ritmo: [0, 0, 0.5, 0.7],
      ativos: [],
    },
    { id: 'c', inicio: 2.9, fim: 3, objetivo: 'Atendimento', texto: 'Oi', ativos: [] },
  ],
}
const demo = (ficha: unknown) => ({
  ...sample,
  cenas: sample.cenas.map((s) => (s.id === 'b' ? { ...s, ficha } : s)),
})
const sheet = { quadroContato: 21, foco: [0.1, 0.9, 0.2], entrada: 'Telefone', camera: 'fixa' }

test('full phrase counts the last word and mask on the export clock', () => {
  const shot = parseProduction(demo(sheet)).cenas[1]
  const a = reading(shot, false)[0]

  assert.equal(a.frames, 39)
  assert.equal(a.fullFrames, 18)
  assert.equal(a.warning, undefined)
  assert.equal(reading({ ...shot, ritmo: [0, 0, 0.5, 0.5] }, false)[0].fullFrames, 24)
  const late = parseProduction(demo({ mascara: { lado: 'direita', inicio: 4, fim: 34 } })).cenas[1]
  const b = reading(late, false)[0]

  assert.equal(b.frames, 39)
  assert.equal(b.fullFrames, 5)
  assert.ok(b.warning)
  assert.equal(revealFraction(late, 67 / 30), 0.5)
  assert.equal(revealFraction(late, 82 / 30), 1)
  assert.deepEqual(poses(shot), [48, 69, 86])
})
test('refuse out-of-shot poses and unsupported directions', () => {
  for (const ficha of [
    null,
    {},
    [],
    { quadroContato: -1 },
    { quadroContato: 39 },
    { quadroContato: 4.2 },
    { camera: 'travelling' },
    { contato: 'a'.repeat(161) },
    { foco: [1, 0, 0] },
    { foco: [0.4, 1.01, 0.3] },
    { foco: [0, 0, NaN] },
    { mascara: { inicio: 1, fim: 1, lado: 'direita' } },
    { mascara: { inicio: 1, fim: 39, lado: 'esquerda' } },
    { mascara: { inicio: 0, fim: 18, lado: 'baixo' } },
    { midia: 'x' },
  ])
    assert.throws(() => parseProduction(demo(ficha)))
  assert.throws(() =>
    parseProduction({
      estilo: 'samba',
      fichas: { plano02: { mascara: { inicio: 1, fim: 3, lado: 'direita' } } },
    }),
  )
  assert.throws(() => parseProduction({ ...demo(sheet), estilo: 'tipografia' }))
})
test('partial board revision preserves omitted fields, media and original in both formats', async () => {
  for (const general of [true, false]) {
    const toInput = (ficha: unknown) =>
      general ? demo(ficha) : { estilo: 'samba', fichas: { plano02: ficha } }
    const plan = parseProduction(toInput(sheet))
    const current = { plan, files: new Map() }
    const input = toInput({ contato: 'Atender' })
    const patch = reviewChanges(current, {
      input,
      plan: parseProduction(input),
      id: '1',
      block: '',
    })!

    assert.equal(patch.length, 1)
    const updated = applyChanges(current, patch)

    assert.equal(plan.cenas[1].ficha?.contato, undefined)
    const reopened = await openProject(new File([await packProject(updated)], 'corte.zip'))

    assert.deepEqual(reopened.plan.cenas[1].ficha, { ...sheet, contato: 'Atender' })
    assert.match(productionRequest('editar', reopened.plan, reopened.plan.cenas[1].id), /Atender/)
  }
})

test('a stale board line is not suggested again alongside a new contact', () => {
  const current = {
    plan: parseProduction(demo({ ...sheet, entrada: 'Rascunho' })),
    files: new Map(),
  }
  const input = demo({ ...sheet, contato: 'Abrir' })
  const changes = reviewChanges(
    current,
    { input, plan: parseProduction(input), id: 'p', block: '' },
    parseProduction(demo(sheet)),
  )!

  assert.equal(changes.length, 2)
  const out = applyChanges(
    current,
    changes.filter((change) => change.suggested),
  )

  assert.equal(out.plan.cenas[1].ficha?.entrada, 'Rascunho')
  assert.equal(out.plan.cenas[1].ficha?.contato, 'Abrir')
})
