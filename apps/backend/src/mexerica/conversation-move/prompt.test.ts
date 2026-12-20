import { expect, test } from 'bun:test'

import { movedFilesBlock } from './prompt'

test('tells the turn where carried files are relative to the workspace', () => {
  const block = movedFilesBlock({
    sessionId: 's1',
    mexericaMovedFiles: { folder: 'imported/s1', at: new Date() },
  })

  expect(block).toContain("Files from this conversation's previous computer are in `imported/s1/`")
  expect(block).toContain('`home-<n>/`')
  expect(block).not.toMatch(/\/(?:Users|home|workspace|var|tmp|etc)\//)
})

test('no line is added without a moved folder or with an unsafe one', () => {
  expect(movedFilesBlock({ sessionId: 's1' })).toBe('')
  expect(
    movedFilesBlock({
      sessionId: 's1',
      mexericaMovedFiles: { folder: '/Users/secret', at: new Date() },
    }),
  ).toBe('')
  expect(
    movedFilesBlock({
      sessionId: 's1',
      mexericaMovedFiles: { folder: 'imported/../escape', at: new Date() },
    }),
  ).toBe('')
})
