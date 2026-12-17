import { describe, expect, test } from 'bun:test'

import {
  clientTimeBlock,
  clientTimeBlockFor,
  clientTimeBlockForDate,
  languageBlock,
  languageBlockFor,
} from './language-prompt'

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

describe('clientTimeBlock', () => {
  test('renders timezone and local calendar date in the client zone', () => {
    // Early UTC morning still falls on the previous calendar day in America/Sao_Paulo.
    const block = clientTimeBlock('America/Sao_Paulo', new Date('2026-12-15T01:30:00Z'))

    expect(block).toContain('<mexerica_client_time>')
    expect(block).toContain('<timezone>America/Sao_Paulo</timezone>')
    expect(block).toContain('<current_date>2026-12-14</current_date>')
    expect(block).toContain('instead of the execution host')
  })

  test('says nothing for missing or invalid time zones', () => {
    expect(clientTimeBlock(null)).toBe('')
    expect(clientTimeBlock('')).toBe('')
    expect(clientTimeBlock('Mars/Olympus')).toBe('')
  })

  test('says nothing for missing or malformed team/user ids', async () => {
    expect(await clientTimeBlockFor(null, null)).toBe('')
    expect(await clientTimeBlockFor('not-an-id', 'not-an-id')).toBe('')
  })

  test('renders an explicit frozen date when valid and ignores malformed dates', () => {
    const block = clientTimeBlockForDate('America/Sao_Paulo', '2026-12-14')

    expect(block).toContain('<timezone>America/Sao_Paulo</timezone>')
    expect(block).toContain('<current_date>2026-12-14</current_date>')
    expect(clientTimeBlockForDate('America/Sao_Paulo', '14/12/2026')).toBe('')
    expect(clientTimeBlockForDate('Mars/Olympus', '2026-12-14')).toBe('')
  })
})
