// Mexerica (MEP-1077): the computer's cut marks in its status, read by both app versions.
import { expect, test } from 'bun:test'

import { defaultStopMark } from '@/mexerica/computer-access/standing'

import { publishAtOnce } from './presence'
import { localRuntimeStatusSchema } from './protocol'

const marks = { screen: 'aaaaaaaaaaaaaaaaaaaaaa', apps: 'bbbbbbbbbbbbbbbbbbbbbb', terminal: 'none' }

test('a status carries the cut marks, and an older app without them still parses', () => {
  expect(localRuntimeStatusSchema.parse({ agents: {}, stopMarks: marks }).stopMarks).toEqual(marks)
  expect(localRuntimeStatusSchema.parse({ agents: {} }).stopMarks).toBeUndefined()
})

test('malformed marks read as none confirmed, never as an app from before them', () => {
  const parsed = localRuntimeStatusSchema.parse({
    agents: {},
    stopMarks: { screen: 'x'.repeat(65) },
  })

  expect(parsed.stopMarks).toEqual({})
  expect(parsed.agents).toEqual({})
})

test('a changed cut mark is published at once, not on the next heartbeat', () => {
  const before = localRuntimeStatusSchema.parse({ agents: {}, stopMarks: marks })
  const stopped = localRuntimeStatusSchema.parse({
    agents: {},
    stopMarks: { ...marks, screen: 'cccccccccccccccccccccc' },
  })

  expect(publishAtOnce(before, stopped)).toBe(true)
  expect(publishAtOnce(before, before)).toBe(false)
})

test('the server tells an app from before cut marks from a mark it cannot confirm', async () => {
  const read = (presence: unknown) =>
    defaultStopMark('owner', 'mac', 'screen', {
      get: () =>
        presence instanceof Error ? Promise.reject(presence) : Promise.resolve(presence as never),
    })

  expect(await read({ conn: 'c', seenAt: 1, status: { agents: {}, stopMarks: marks } })).toBe(
    marks.screen,
  )
  expect(await read({ conn: 'c', seenAt: 1, status: { agents: {} } })).toBeUndefined()
  expect(await read({ conn: 'c', seenAt: 1, status: { agents: {}, stopMarks: {} } })).toBeNull()
  expect(await read({ conn: 'c', seenAt: 1 })).toBeNull()
  expect(await read(null)).toBeNull()
  expect(await read(new Error('redis down'))).toBeNull()
})
