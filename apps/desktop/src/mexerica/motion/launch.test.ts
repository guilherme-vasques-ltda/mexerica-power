import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { cleanTemplateText, compactLaunch, launchPlan, launchDraft } from './launch.ts'
import { openProject, packProject } from './media/project.ts'
import { parseProduction, readProduction, productionRequest } from './production.ts'

import type { AgentPersistedMessage } from '../../api/agent-types'

const skill = readFileSync(
  new URL(
    '../../../electron/mexerica/bot-packages/packages/mexerica-motion/skills/lancamento/SKILL.md',
    import.meta.url,
  ),
  'utf8',
)
const block = skill.split('```mexerica-producao\n')[1].split('\n```')[0]
const sample = JSON.parse(block)
const post = {
  id: 'reply',
  metadata: { sender: { type: 'agent', id: 'motion' } },
} as AgentPersistedMessage
const proposal = (value: unknown) =>
  readProduction(post, 'motion', ['```mexerica-producao', JSON.stringify(value), '```'].join('\n'))

test('typed launch text stays editable while invalid incoming text is rejected', () => {
  const typed = '  São` João\n\t!'
  const nome = cleanTemplateText(typed)

  assert.equal(nome, '  São João!')
  assert.equal(launchPlan({ estilo: 'lancamento', evento: { nome } }).evento?.nome, 'São João!')
  assert.equal(proposal({ estilo: 'lancamento', evento: { nome: typed } }), null)
})

test('the packaged launch script is the same as the local template in either orientation', () => {
  assert.deepEqual(compactLaunch(launchPlan()), sample)
  for (const formato of ['9:16', '16:9']) {
    const plan = proposal({ ...sample, formato })?.plan

    assert.ok(plan)
    assert.deepEqual(plan, parseProduction({ estilo: 'lancamento', formato }))
    assert.equal(plan.formato, formato)
    assert.equal(plan.cenas.length, 11)
    assert.equal(plan.segundos, 24)
    assert.equal(plan.cenas.at(-1)?.fim, 24)
    for (const [i, scene] of plan.cenas.entries()) {
      assert.equal(scene.inicio, plan.cenas[i - 1]?.fim ?? 0)
      assert.equal(scene.texto, sample.textos[scene.id])
    }
  }
})
test('a launch offer cannot replace the timeline, add tracks, change volume or use unknown fields', () => {
  for (const change of [
    { formato: '4:3' },
    { cenas: [] },
    { segundos: 23 },
    { modelo: 'fal' },
    { volumes: { voz: 0 } },
    { evento: { nome: ' ' } },
    { evento: null },
    { evento: { url: 'x'.repeat(25) } },
    { textos: { bloco: 'novo' } },
    { textos: { reacao: 'x'.repeat(19) } },
    { textos: { site: 'x\ny' } },
    { textos: { mapa: 1 } },
    { textos: [] },
    { faixas: [] },
  ])
    assert.equal(proposal({ ...sample, ...change }), null)
  for (const voz of [null, -1, 2, '4', Infinity])
    assert.throws(() => launchPlan({ ...sample, volumes: { voz } }))
})
test('launch drafts only collapse a canonical request and preserve free text, local audio stays private', () => {
  const plan = launchPlan({ ...sample, volumes: { musica: 0.42 } })
  const text = productionRequest('editar', plan, 'mapa')
  const view = launchDraft(text + '\nMude a entrada.')

  assert.equal(view?.description, 'Mude a entrada.')
  assert.equal(view?.header, text)
  assert.equal(view?.plan.formato, '9:16')
  assert.doesNotMatch(text, /volumes|faixas|media\/|0\.42/u)
  assert.equal(launchDraft(text.replace('preview-only', 'execute')), undefined)
  assert.equal(launchDraft(text + 'mais texto'), undefined)
  const offer = proposal(JSON.parse(text.slice('/editar '.length)).projeto)

  assert.deepEqual(offer?.plan, launchPlan())
})
test('the local archive keeps the active composition, updated venue and independent tracks', async () => {
  const plan = launchPlan({
    estilo: 'lancamento',
    formato: '16:9',
    evento: { local: 'Vila Nova' },
    volumes: { voz: 0, musica: 0.71 },
    textos: { assinatura: 'Seu time aqui.' },
  })
  const files = new Map([
    ['voz', new Blob(['voz'], { type: 'audio/flac' })],
    ['musica', new Blob(['trilha'], { type: 'audio/mpeg' })],
  ])
  const zip = await packProject({ plan, files })
  const reopened = await openProject(new File([zip], 'lancamento.zip'))

  assert.deepEqual(reopened.plan, plan)
  assert.equal(reopened.plan.cenas[4].texto, 'Vila Nova')
  assert.equal(await reopened.files.get('musica')?.text(), 'trilha')
  assert.equal(reopened.files.has('efeito'), false)
})
