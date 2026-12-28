import assert from 'node:assert/strict'
import { test } from 'node:test'

import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'

import { launchPlan } from '../launch.ts'
import { parseProduction } from '../production.ts'

import { MediaProblem } from './problem.ts'
import { bind, openProject, packProject, UnsupportedArtwork } from './project.ts'

const plan = parseProduction({
  objetivo: 'Demo',
  formato: '9:16',
  segundos: 2,
  ativos: [
    { id: 'mov', tipo: 'video' },
    { id: 'voz', tipo: 'voz' },
  ],
  cenas: [{ id: 'one', objetivo: 'Show', inicio: 0, fim: 2, ativos: ['mov', 'voz'] }],
})
const readZip = async (blob: Blob) => unzipSync(new Uint8Array(await blob.arrayBuffer()))

test('QuickTime and M4A aliases keep their original bytes and survive reopening', async () => {
  for (const [video, audio] of [
    ['video/quicktime', 'audio/x-m4a'],
    ['video/x-mov', 'audio/m4a'],
    ['', 'application/octet-stream'],
  ]) {
    const clip = new File(['clip'], 'clip.MOV', { type: video })
    const voice = new File(['voice'], 'recording.m4a', { type: audio })
    const files = bind(plan, bind(plan, new Map(), 'mov', clip), 'voz', voice)

    assert.equal(files.get('voz')?.type, 'audio/mp4')
    assert.equal(files.get('mov')?.type, 'video/quicktime')
    const zip = await packProject({ plan, files })
    const entries = await readZip(zip)

    assert.equal(
      (JSON.parse(strFromU8(entries['projeto.json'])) as Record<string, unknown>).versaoArte,
      1,
    )
    assert.equal(strFromU8(entries['media/voz.m4a']), 'voice')
    assert.equal(strFromU8(entries['media/mov.mov']), 'clip')
    const restored = await openProject(new File([zip], 'mobile.zip'))

    assert.deepEqual(restored.plan, plan)
    assert.equal(restored.files.get('mov')?.type, 'video/quicktime')
    assert.equal(await restored.files.get('voz')?.text(), 'voice')
  }
})

test('a mistyped video and an oversized track preserve the prior attachment', () => {
  const files = bind(plan, new Map(), 'voz', new Blob(['x'], { type: 'audio/mp4' }))

  assert.throws(
    () => bind(plan, files, 'voz', new File(['other'], 'test.m4a', { type: 'video/mp4' })),
    MediaProblem,
  )
  assert.throws(
    () =>
      bind(
        plan,
        files,
        'voz',
        new Blob([new Uint8Array(20 * 1024 * 1024 + 1)], { type: 'audio/mpeg' }),
      ),
    { asset: 'voz', reason: 'size' },
  )
  assert.equal(files.get('voz')?.size, 1)
})

test('versioned artwork reloads from a launch archive and legacy projects stay readable', async () => {
  const launch = launchPlan()
  const zip = await packProject({ plan: launch, files: new Map() })
  const entries = await readZip(zip)
  const data = JSON.parse(strFromU8(entries['projeto.json'])) as Record<string, unknown>

  assert.equal(data.versaoArte, 1)
  assert.deepEqual((await openProject(new File([zip], 'test.zip'))).plan, launch)
  delete data.versaoArte
  const old = zipSync({ 'projeto.json': strToU8(JSON.stringify(data)) }, { level: 0 })

  assert.deepEqual((await openProject(new File([new Uint8Array(old)], 'legacy.zip'))).plan, launch)
  for (const versaoArte of [2, null, '1']) {
    const text = JSON.stringify({ ...data, versaoArte })
    const bytes = zipSync({ 'projeto.json': strToU8(text) }, { level: 0 })

    await assert.rejects(openProject(new File([text], 'future.json')), UnsupportedArtwork)
    await assert.rejects(
      openProject(new File([new Uint8Array(bytes)], 'future.zip')),
      UnsupportedArtwork,
    )
  }
})
