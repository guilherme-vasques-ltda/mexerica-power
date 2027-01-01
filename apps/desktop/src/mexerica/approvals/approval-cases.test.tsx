// Every request of `cards.json`, in each place an approval is answered: what the person must see
// before Approve, and when there is no Approve at all.
import assert from 'node:assert/strict'

import { test } from 'bun:test'

import cases from '../../../../backend/src/mexerica/approval-cases/cards.json'

import { inConversation, live, SURFACES, textOf } from './test-surfaces'

type Case = {
  title: string
  said?: string
  input?: unknown
  approve: boolean
  sees: string[]
}

const PLACES: Record<string, (asked: Case) => Promise<string>> = {
  chat: ({ title, said, input }) => textOf(SURFACES.chat({ title, description: said, input })),
  inbox: ({ title, said, input }) => textOf(SURFACES.inbox({ title, description: said, input })),
  conversation: ({ title, said, input }) => inConversation(live(said ?? title, input, title)),
}

for (const [place, draw] of Object.entries(PLACES))
  for (const [name, asked] of Object.entries(cases as Record<string, Case>))
    test(`${place}: ${name}`, async () => {
      const text = await draw(asked)

      for (const seen of asked.sees) assert.ok(text.includes(seen), `${seen} is not in sight`)
      assert.equal(/Approve/.test(text), asked.approve, text.slice(0, 400))
    })

test('inbox: the text that scrolls on its own never holds the command', async () => {
  const asked = (cases as Record<string, Case>)['a long text before the command']!
  const text = await PLACES.inbox!(asked)
  const words = text.indexOf(asked.said!.slice(0, 60))

  assert.notEqual(words, -1)
  assert.ok(text.indexOf('rm -rf build') < words)
})
