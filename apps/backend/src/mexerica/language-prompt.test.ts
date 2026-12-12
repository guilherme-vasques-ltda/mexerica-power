import { describe, expect, test } from 'bun:test'

import { languageBlock, languageBlockFor } from './language-prompt'

describe('languageBlock', () => {
  test('names the language of the account for titles and Inbox questions', () => {
    const block = languageBlock('pt-BR')

    expect(block).toContain('Brazilian Portuguese')
    expect(block).toContain('request_user_decision')
    expect(block).toContain('title')
  })

  test.each([
    ['pt', 'Brazilian Portuguese'],
    ['es-MX', 'Spanish'],
    ['en-US', 'English'],
  ])('%s maps to %s', (tag, name) => {
    expect(languageBlock(tag)).toContain(name)
  })

  test('says nothing without a known language', () => {
    expect(languageBlock(null)).toBe('')
    expect(languageBlock('xx')).toBe('')
  })

  test('says nothing for a missing or malformed user id', async () => {
    expect(await languageBlockFor(null)).toBe('')
    expect(await languageBlockFor('not-an-id')).toBe('')
  })
})
