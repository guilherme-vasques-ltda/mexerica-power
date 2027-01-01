import { expect, test } from 'bun:test'

import { OpenAbConnectionLostError } from '@/lib/claude-code-preview/openab-acp-errors'

import { askAgainAfterMove } from './ask-again'

const click = {
  operation: 'resolve',
  userId: 'u',
  waitId: 'w',
  decision: { approved: true, optionId: 'allow-once' },
}
const back = () => Promise.resolve(true)

/** A computer whose connection drops on the first request, before or after it kept the decision. */
function computer(kept: Record<string, unknown> | null, keepsFirst = false) {
  const asked: unknown[] = []
  let decision = kept

  const ask = (params: Record<string, unknown>): Promise<Record<string, unknown>> => {
    asked.push(params.operation)
    const free = decision === null

    if (params.operation === 'read') return Promise.resolve({ decision })
    if (asked.length > 1 || keepsFirst)
      decision ??= { ...click.decision, kind: 'agent-permission', resolvedAt: 1 }
    if (asked.length === 1) return Promise.reject(new OpenAbConnectionLostError('moving'))

    return Promise.resolve({ resolved: free })
  }

  return { ask, asked }
}

test('a click that the move cut off is sent again', async () => {
  const { ask, asked } = computer(null)

  expect(await askAgainAfterMove(ask, click, undefined, back)).toEqual({ resolved: true })
  expect(asked).toEqual(['resolve', 'resolve'])
})

test('a click kept before the connection fell still counts', async () => {
  const { ask } = computer(null, true)

  expect(await askAgainAfterMove(ask, click, undefined, back)).toEqual({ resolved: true })
})

test('another decision that came first is not taken for this click', async () => {
  const { ask } = computer({ approved: false, kind: 'agent-permission', resolvedAt: 1 })

  expect(await askAgainAfterMove(ask, click, undefined, back)).toEqual({ resolved: false })
})

test('a computer that does not come back leaves the error as it was', async () => {
  const { ask, asked } = computer(null)
  const away = () => Promise.resolve(false)

  await expect(askAgainAfterMove(ask, click, undefined, away)).rejects.toThrow('moving')
  expect(asked).toEqual(['resolve'])
})
