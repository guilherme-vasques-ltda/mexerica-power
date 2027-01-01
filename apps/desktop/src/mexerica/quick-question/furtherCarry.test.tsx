import { expect, test } from 'bun:test'
import { Window } from 'happy-dom'

import { setStorageAccount } from '../../app/accountStorage.ts'

import { carriedTitle, driveMarkdown, excerptFromSelection, plainCarry } from './carry.ts'
import { copyId, readCopy, writeCopy } from './copyMemory.ts'
import { furtherTitle } from './furtherLeave.ts'

import type { QuickQuestionSource } from '../../../shared/mexerica/quick-question.ts'

const source = (id: number, url: string, title: string): QuickQuestionSource => ({
  id,
  title,
  url,
  domain: 'example.com',
  reading: 'found',
})

test('a selection keeps the [n] buttons and the line between paragraphs', () => {
  const dom = new Window()
  const host = dom.document.createElement('div')

  host.innerHTML = '<p>Saturdays <button>[1]</button>.</p><p>Rain <button>[2]</button>.</p>'
  dom.document.body.append(host)
  const range = dom.document.createRange()

  range.selectNodeContents(host)
  Object.assign(dom, {
    getSelection: () => ({
      rangeCount: 1,
      isCollapsed: false,
      anchorNode: host,
      focusNode: host,
      getRangeAt: () => range,
      // What a browser returns when the buttons are `user-select: none`.
      toString: () => 'Saturdays .\n\nRain .',
    }),
  })
  expect(excerptFromSelection(host as never, 'whole')).toBe('Saturdays [1].\n\nRain [2].')
})

test('a private address used as the title does not travel', () => {
  const sources = [
    source(1, 'https://wiki.internal/plan?k=1', 'https://wiki.internal/plan?k=1'),
    source(2, 'https://files.lan/x', 'Status of files.lan'),
  ]

  for (const text of [plainCarry('Q', 'E', sources), driveMarkdown('Q', 'E', sources)]) {
    expect(text).not.toContain('internal')
    expect(text).not.toContain('files.lan')
    expect(text).toContain('Private link')
  }
  expect(carriedTitle(source(3, 'https://files.lan/x', 'Desk'))).toBe('Desk')
  expect(carriedTitle(source(4, 'https://example.com/x', 'example.com'))).toBe('example.com')
})

test('a long title never ends in half an emoji', () => {
  expect(furtherTitle(`${'a'.repeat(159)}🍊 end`)).toBe('a'.repeat(159))
  expect(furtherTitle(`${'a'.repeat(158)}🍊 end`)).toBe(`${'a'.repeat(158)}🍊`)
})

test('the copy memory is small and forgotten with the account', () => {
  const ids = Array.from({ length: 21 }, (_, n) => copyId('team', 'ana', 'Q', String(n)))

  for (const id of ids) writeCopy(id, { key: id })
  expect(readCopy(ids[0] ?? '')).toBeUndefined()
  expect(readCopy(ids[20] ?? '')).toBeTruthy()
  setStorageAccount('bia@server')
  expect(readCopy(ids[20] ?? '')).toBeUndefined()
  setStorageAccount(null)
})

test('Portuguese says conversation, not chat, in this feature', async () => {
  for (const language of ['pt-BR', 'pt-PT']) {
    const texts = (await import(`../../i18n/locales/${language}.json`)).default as Record<
      string,
      string
    >

    for (const key of [
      'That chat is no longer yours. Choose another destination.',
      'This stays as a draft in your private chat. Nothing is sent.',
    ]) {
      expect(texts[key]).toContain('conversa')
      expect(texts[key]).not.toMatch(/chat/i)
    }
  }
})
