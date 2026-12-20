import { expect, test } from 'bun:test'

import { outsideOutputBlocks } from '@/mexerica/outside-content'

import { publishMarkedOrdinaryResult } from './external-read'

const result = { content: [{ type: 'text' as const, text: 'external-private-fixture' }] }

test('marks external data before publishing a sanitized result', async () => {
  const order: string[] = []
  const answer = await publishMarkedOrdinaryResult(result, [], async () => {
    await Promise.resolve()
    order.push('marker')

    return true
  })

  order.push('returned')
  expect(answer).toEqual({ content: [...outsideOutputBlocks(), ...result.content] })
  expect(order).toEqual(['marker', 'returned'])
})

test('marker failures never publish data in the success or error payload', async () => {
  for (const mark of [() => Promise.resolve(false), () => Promise.reject(new Error('fixture'))]) {
    const answer = await publishMarkedOrdinaryResult(result, [], mark)

    expect(answer.isError).toBe(true)
    expect(JSON.stringify(answer)).not.toContain('external-private-fixture')
  }
})
