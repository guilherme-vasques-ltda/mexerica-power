import { expect, test } from 'bun:test'

import { mexericaDecisionFilesConfig } from '@/config/mexerica-decision-files'

import { decisionFiles } from './decision-files'

test('files on an agent question are off unless the server turns them on', () => {
  const saved = process.env.MEXERICA_DECISION_FILES

  try {
    delete process.env.MEXERICA_DECISION_FILES
    expect(mexericaDecisionFilesConfig().enabled).toBe(false)
  } finally {
    if (saved !== undefined) process.env.MEXERICA_DECISION_FILES = saved
  }
})

test('while off, a question is published without its files', () => {
  expect(decisionFiles(['group-1'], false)).toBeUndefined()
  expect(decisionFiles(['group-1'], true)).toEqual(['group-1'])
})
