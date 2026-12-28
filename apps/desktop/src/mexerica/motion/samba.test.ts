import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { launchDraft } from './launch.ts'
import { openProject, packProject } from './media/project.ts'
import { materials, parseProduction, productionRequest, readProduction } from './production.ts'
import { applyChanges, reviewChanges } from './revision.ts'
import { sambaPlan } from './samba.ts'
import { sambaCopy } from './sambaCopy.ts'

import type { AgentPersistedMessage } from '../../api/agent-types'

const message = {
  id: 'film',
  metadata: { sender: { type: 'agent', id: 'motion' } },
} as AgentPersistedMessage
const skill = readFileSync(
  new URL(
    '../../../electron/mexerica/bot-packages/packages/mexerica-motion/skills/lancamento/SKILL.md',
    import.meta.url,
  ),
  'utf8',
)
const examples = skill
  .split('```mexerica-producao\n')
  .slice(1)
  .map((s) => JSON.parse(s.split('\n```')[0]))
  .filter((d) => d.estilo === 'samba')

function offer(input: unknown) {
  return readProduction(
    message,
    'motion',
    ['```mexerica-producao', JSON.stringify(input), '```'].join('\n'),
  )
}

test('SAMBA covers 720 frames with eight local clips and a three-track mix', () => {
  const plan = offer(examples[0])?.plan

  assert.ok(plan)
  assert.equal(plan.formato, '9:16')
  assert.equal(plan.segundos, 30)
  assert.equal(materials(plan).length, 11)
  assert.ok(plan.ativos.every((a) => a.modo === 'local'))
  assert.deepEqual(
    plan.faixas.map((s) => s.id),
    ['voz', 'musica', 'efeito'],
  )
  assert.equal(plan.cenas.length, 21)
  assert.deepEqual(
    plan.cenas.map((s) => s.texto),
    sambaCopy,
  )
  for (const [i, shot] of plan.cenas.entries()) {
    assert.equal(shot.inicio, plan.cenas[i - 1]?.fim ?? 0)
    assert.ok(Number.isInteger(shot.fim * 24))
    const duration = plan.ativos.find((a) => a.id === shot.midia)?.duracao

    assert.ok(duration && shot.corte + shot.fim - shot.inicio <= duration)
  }
  assert.equal(plan.cenas.at(-1)?.fim, 30)
  assert.deepEqual(
    plan.ativos.filter((a) => a.tipo === 'video').map((a) => Number(a.duracao) * 24),
    [132, 105, 42, 90, 75, 99, 93, 84],
  )
})
test('SAMBA changes only the requested title. Message data cannot replace files or gains', async () => {
  const patch = offer(examples[1])

  assert.ok(patch)
  const plan = sambaPlan({
    estilo: 'samba',
    textos: { plano01: 'VAMOS?', plano02: '' },
    volumes: { voz: 0.36 },
  })
  const files = new Map(
    plan.ativos.map((a) => [
      a.id,
      new Blob([a.id], { type: a.tipo === 'video' ? 'video/mp4' : 'audio/flac' }),
    ]),
  )
  const changes = reviewChanges({ plan, files }, patch)

  assert.ok(changes)
  assert.deepEqual(
    changes.map((c) => c.id),
    ['scene:plano21'],
  )
  const result = applyChanges({ plan, files }, changes)

  assert.deepEqual(result.files, files)
  assert.equal(result.plan.faixas[0].ganho, 0.36)
  assert.deepEqual(plan.cenas.slice(0, 20), result.plan.cenas.slice(0, 20))
  assert.equal(result.plan.cenas[20].texto, examples[1].textos.plano21)
  const draft = productionRequest('editar', result.plan, 'plano21')

  assert.ok(!/volume|\.mp4|\.flac/.test(draft))
  assert.equal(launchDraft(draft)?.plan.cenas[0].texto, 'VAMOS?')
  const zip = await packProject(result)
  const copy = await openProject(new File([zip], 'SAMBA-Motion.zip'))

  assert.deepEqual(copy.plan, result.plan)
  for (const [key, blob] of files)
    assert.equal(await copy.files.get(key)?.text(), await blob.text())
})
test('SAMBA rejects altered layout, tracks, invalid beat count and unknown fields', () => {
  for (const change of [
    { formato: '16:9' },
    { volumes: { voz: 0.2 } },
    { textos: { plano22: 'x' } },
    { textos: { plano21: 'x'.repeat(51) } },
    { ativos: [] },
    { segundos: 15 },
    { faixas: [] },
    { textos: { plano01: 'X|Y' } },
    { textos: { plano21: null } },
  ])
    assert.equal(offer({ estilo: 'samba', ...change }), null)
  assert.throws(() => parseProduction({ estilo: 'samba', volumes: { voz: -1 } }))
  assert.equal(
    offer({ estilo: 'samba', textos: { plano21: 'a|b|c' } })?.plan.cenas.at(-1)?.texto,
    'a | b | c',
  )
})
