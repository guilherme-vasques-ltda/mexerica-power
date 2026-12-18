// Mexerica (MEP-1077): the computer's cut marks in its status, read by both app versions.
import { expect, test } from 'bun:test'

import { publishAtOnce } from './presence'
import { localRuntimeStatusSchema } from './protocol'

const marks = { screen: 'aaaaaaaaaaaaaaaaaaaaaa', apps: 'bbbbbbbbbbbbbbbbbbbbbb', terminal: 'none' }

test('a status carries the cut marks, and an older app without them still parses', () => {
  expect(localRuntimeStatusSchema.parse({ agents: {}, stopMarks: marks }).stopMarks).toEqual(marks)
  expect(localRuntimeStatusSchema.parse({ agents: {} }).stopMarks).toBeUndefined()
})

test('malformed marks are dropped instead of failing the whole status', () => {
  const parsed = localRuntimeStatusSchema.parse({
    agents: {},
    stopMarks: { screen: 'x'.repeat(65) },
  })

  expect(parsed.stopMarks).toBeUndefined()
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
