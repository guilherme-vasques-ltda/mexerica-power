// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { afterEach, expect, test } from 'bun:test'

import { mexericaMemoryConfig } from './mexerica-memory'

const saved = process.env.MEXERICA_PROJECTS_AREA

afterEach(() => {
  if (saved === undefined) delete process.env.MEXERICA_PROJECTS_AREA
  else process.env.MEXERICA_PROJECTS_AREA = saved
})

test('the projects area is on when nothing is set', () => {
  delete process.env.MEXERICA_PROJECTS_AREA
  expect(mexericaMemoryConfig().projectsArea).toBe(true)
})

test('the operator can turn the projects area off', () => {
  process.env.MEXERICA_PROJECTS_AREA = 'false'
  expect(mexericaMemoryConfig().projectsArea).toBe(false)
})

const savedNotes = process.env.MEXERICA_PROJECT_NOTES

afterEach(() => {
  if (savedNotes === undefined) delete process.env.MEXERICA_PROJECT_NOTES
  else process.env.MEXERICA_PROJECT_NOTES = savedNotes
})

test('project notes are on when nothing is set', () => {
  delete process.env.MEXERICA_PROJECT_NOTES
  expect(mexericaMemoryConfig().projectNotes).toBe(true)
})

test('the operator can turn project notes off', () => {
  process.env.MEXERICA_PROJECT_NOTES = 'false'
  expect(mexericaMemoryConfig().projectNotes).toBe(false)
})
