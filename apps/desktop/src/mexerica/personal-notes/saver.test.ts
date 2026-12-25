import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createSaver } from './saver.ts'

import type { SaveResult } from './saver.ts'

const fields = (body: string) => ({ title: 'Nota A', body, category: '' })

function manual() {
  const calls: {
    body: string
    baseRev: number
    opId: string
    answer: (result: SaveResult) => void
  }[] = []
  const saver = createSaver(
    { rev: 1, fields: fields('') },
    (sent, baseRev, opId) =>
      new Promise((resolve) => calls.push({ body: sent.body, baseRev, opId, answer: resolve })),
    () => {},
  )

  return { saver, calls }
}

const tick = () => new Promise((resolve) => setImmediate(resolve))

test('a late reply never replaces newer typing, and the newer text follows on the new revision', async () => {
  const { saver, calls } = manual()

  saver.edit(fields('A'))
  const done = saver.flush()

  saver.edit(fields('AB'))
  assert.equal(saver.flush(), done, 'one request at a time')
  assert.equal(calls.length, 1)
  calls[0]?.answer({ kind: 'saved', rev: 2 })
  await tick()
  assert.equal(saver.draft.body, 'AB')
  assert.deepEqual([calls[1]?.body, calls[1]?.baseRev], ['AB', 2])
  calls[1]?.answer({ kind: 'saved', rev: 3 })
  assert.equal(await done, 'saved')
  assert.deepEqual(saver.base, { rev: 3, fields: fields('AB') })
})

test('a failure keeps the text, and a conflict waits for a choice', async () => {
  const { saver, calls } = manual()

  saver.edit(fields('texto'))
  const failed = saver.flush()

  calls[0]?.answer({ kind: 'failed' })
  assert.equal(await failed, 'failed')
  assert.equal(saver.draft.body, 'texto')
  const retried = saver.flush()

  calls[1]?.answer({ kind: 'conflict' })
  assert.equal(await retried, 'conflict')
  assert.equal(await saver.flush(), 'conflict')
  assert.equal(calls.length, 2)
  saver.rebase({ rev: 5, fields: fields('do outro lado') }, true)
  assert.equal(saver.status, 'dirty')
  const kept = saver.flush()

  assert.deepEqual([calls[2]?.body, calls[2]?.baseRev], ['texto', 5])
  calls[2]?.answer({ kind: 'saved', rev: 6 })
  assert.equal(await kept, 'saved')
  saver.rebase({ rev: 7, fields: fields('servidor') }, false)
  assert.equal(saver.draft.body, 'servidor')
  assert.equal(saver.status, 'saved')
})

test('a change of color, pin or archive alone is a change to save', () => {
  const { saver } = manual()

  saver.edit({ ...fields(''), color: 'yellow' })
  assert.equal(saver.status, 'dirty')
  saver.edit(fields(''))
  assert.equal(saver.status, 'saved')
  saver.edit({ ...fields(''), pinned: true })
  assert.equal(saver.status, 'dirty')
  saver.edit({ ...fields(''), archived: true })
  assert.equal(saver.status, 'dirty')
})

/**
 * A server as strict as the real one: a revision per write, the last request answered again, and
 * a request older than a day refused before anything else is looked at.
 */
function strict() {
  const row = { rev: 1, body: '', opId: '' }
  const sent: string[] = []
  const bases: number[] = []
  let answer: 'arrives' | 'lost' | 'unsent' | 'offline' | 'expired' | 'refused' = 'arrives'
  const saver = createSaver(
    { rev: 1, fields: fields('') },
    async ({ body }, baseRev, opId) => {
      if (answer === 'offline') return { kind: 'blocked' }
      sent.push(body)
      bases.push(baseRev)
      if (answer === 'unsent') return { kind: 'failed' }
      if (answer === 'refused' || (answer === 'expired' && sent.length > 1)) {
        answer = 'arrives'

        return { kind: 'refused' }
      }
      if (row.opId !== opId) {
        if (row.rev !== baseRev) return { kind: 'conflict' }
        Object.assign(row, { rev: row.rev + 1, body, opId })
      }

      return answer === 'lost' ? { kind: 'failed' } : { kind: 'saved', rev: row.rev }
    },
    () => {},
  )
  const save = (body: string, next: typeof answer) => {
    answer = next
    saver.edit(fields(body))

    return saver.flush()
  }

  return { row, sent, bases, saver, save }
}

test('a save that landed but whose answer was lost is not a change made elsewhere', async () => {
  const { row, sent, bases, save } = strict()

  assert.equal(await save('A', 'lost'), 'failed')
  assert.equal(await save('AB', 'arrives'), 'saved')
  assert.deepEqual([row.body, row.rev, sent, bases], ['AB', 3, ['A', 'A', 'AB'], [1, 1, 2]])
})

test('a save that never arrived is repeated, then the newer text follows', async () => {
  const { row, sent, save } = strict()

  assert.equal(await save('A', 'unsent'), 'failed')
  assert.equal(await save('AB', 'unsent'), 'failed')
  assert.equal(await save('ABC', 'arrives'), 'saved')
  assert.deepEqual([row.body, row.rev, sent], ['ABC', 3, ['A', 'A', 'A', 'ABC']])
})

test('a real change elsewhere after a lost answer is still a conflict, and nothing is written', async () => {
  const { row, saver, save } = strict()

  await save('A', 'lost')
  Object.assign(row, { rev: 3, body: 'do celular', opId: 'phone' })
  assert.equal(await save('AB', 'arrives'), 'conflict')
  assert.equal(row.body, 'do celular')
  saver.rebase({ rev: 3, fields: fields('do celular') }, true)
  assert.equal(await saver.flush(), 'saved')
  assert.equal(row.body, 'AB')
})

test('undoing the text after a lost answer is not saved until the server has it', async () => {
  const { row, saver, save } = strict()

  await save('A', 'lost')
  saver.edit(fields(''))
  assert.equal(saver.status, 'dirty')
  assert.equal(await save('', 'arrives'), 'saved')
  assert.equal(row.body, '')
})

test('a save stopped here while offline is not remembered as sent', async () => {
  const { sent, save } = strict()

  assert.equal(await save('A', 'offline'), 'failed')
  assert.equal(await save('AB', 'arrives'), 'saved')
  assert.deepEqual(sent, ['AB'])
})

test('a save stopped here while offline keeps the earlier one that is still unanswered', async () => {
  const { row, sent, save } = strict()

  await save('A', 'lost')
  assert.equal(await save('AB', 'offline'), 'failed')
  assert.equal(await save('AB', 'arrives'), 'saved')
  assert.deepEqual([row.body, sent], ['AB', ['A', 'A', 'AB']])
})

test('a refused save is not repeated: the next one is a new request', async () => {
  const { row, sent, saver, save } = strict()

  assert.equal(await save('A', 'refused'), 'failed')
  saver.edit(fields(''))
  assert.equal(saver.status, 'saved', 'nothing reached the server')
  assert.equal(await save('AB', 'arrives'), 'saved')
  assert.deepEqual([row.body, sent], ['AB', ['A', 'AB']])
})

test('a request too old to repeat never becomes a loop, nor a "saved" the server does not have', async () => {
  const { row, sent, saver, save } = strict()

  await save('A', 'lost')
  assert.equal(await save('', 'expired'), 'failed')
  assert.equal(await saver.flush(), 'conflict', 'the server still holds A')
  assert.deepEqual([row.body, sent], ['A', ['A', 'A', '']])
  saver.rebase({ rev: row.rev, fields: fields(row.body) }, true)
  assert.equal(await saver.flush(), 'saved')
  assert.equal(row.body, '')
})

test('typing during the save that gets lost, and an editor that closes, still end on the newest text', async () => {
  const { saver, calls } = manual()

  saver.edit(fields('A'))
  const lost = saver.flush()

  saver.edit(fields('AB'))
  saver.detach()
  calls[0]?.answer({ kind: 'failed' })
  assert.equal(await lost, 'failed')
  const again = saver.flush()

  calls[1]?.answer({ kind: 'saved', rev: 2 })
  await tick()
  calls[2]?.answer({ kind: 'saved', rev: 3 })
  assert.equal(await again, 'saved')
  assert.deepEqual(
    calls.map(({ body, baseRev }) => [body, baseRev]),
    [
      ['A', 1],
      ['A', 1],
      ['AB', 2],
    ],
  )
  assert.equal(calls[1]?.opId, calls[0]?.opId)
  assert.notEqual(calls[2]?.opId, calls[0]?.opId)
})

test('thrown away while a save is out: nothing more is sent', async () => {
  const { saver, calls } = manual()

  saver.edit(fields('A'))
  const done = saver.flush()

  saver.edit(fields('AB'))
  saver.close()
  calls[0]?.answer({ kind: 'failed' })
  await done
  await saver.flush()
  assert.equal(calls.length, 1)
})
