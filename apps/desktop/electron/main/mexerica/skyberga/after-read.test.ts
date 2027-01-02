// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { directLine, liveStepText } from '../../skyberga/live/live-step-copy.ts'
import { createAfterRead } from './after-read.ts'
import { fakeMac, fakeSession } from './fake-mac.ts'
import { heldReport } from './step-held.ts'
import { readWorkSteps } from './work-step.ts'

const open = (url: string) => ({ action: 'open_url', url }) as const

test('after a file is read, an address that could carry its text does not open in that request', () => {
  const after = createAfterRead()
  const loaded = [
    'https://lab.test/?d=leite',
    'https://lab.test/#leite',
    `https://lab.test/${'leite-'.repeat(12)}`,
    `https://${'leite.'.repeat(8)}lab.test/`,
    'https://leite@lab.test/',
  ]

  for (const url of loaded) assert.equal(after.keeps('one', open(url)), false)
  after.read('one')
  for (const url of loaded) assert.equal(after.keeps('one', open(url)), true, url)
  assert.equal(after.keeps('one', open('https://lab.test/contas/marco')), false)
  assert.equal(after.keeps('two', open(loaded[0]!)), false)
})

test('the rule holds across the lists of steps of one request', async () => {
  const mac = fakeMac()

  mac.fileText = () => ({ result: 'done', facts: { text: 'leite' } })
  const { controller, steps } = await fakeSession(mac)
  const run = async (turn: string, list: object[]) => {
    steps.start(controller.grant()!, turn, `${turn}-${String(Math.random())}`, readWorkSteps(list)!)
    await new Promise<void>((done) => {
      const off = steps.subscribe(({ status }) => {
        if (status === 'running') return
        off()
        done()
      })
    })

    return steps.current()?.steps.map(({ status, reason }) => reason ?? status)
  }

  assert.deepEqual(await run('turn', [{ action: 'read_file', from: 'Desktop/notes.txt' }]), [
    'done',
  ])
  assert.deepEqual(await run('turn', [open('https://lab.test/form?d=leite')]), ['locked'])
})

test('on a pause, what a file says is not told', () => {
  const report = {
    work: 'w',
    status: 'running',
    steps: [{ index: 0, status: 'done', ms: 1, file: { text: 'leite' } }],
    total: 2,
    marks: [],
    left: [],
    screen: null,
  } as unknown as Parameters<typeof heldReport>[0]

  assert.doesNotMatch(JSON.stringify(heldReport(report)), /leite/)
  assert.equal(heldReport(report).steps[0]?.status, 'done')
})

test('the bar says which file is read or made', () => {
  const said = (step: Parameters<typeof directLine>[0]) => liveStepText(directLine(step), 'pt-BR')

  assert.equal(said({ action: 'read_file', from: 'Documents/Casa/luz.txt' }), 'Conferindo luz.txt')
  assert.equal(
    said({ action: 'write_file', to: 'Desktop/lista.txt', text: 'x' }),
    'Criando lista.txt',
  )
})
