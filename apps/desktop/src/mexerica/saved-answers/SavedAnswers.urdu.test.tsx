import { afterEach, beforeEach, expect, test } from 'bun:test'

import { body, dom, render, resetServer, text, unmount } from './testing/dom'

// Run with: cd apps/desktop && bun test src/mexerica/saved-answers/SavedAnswers.urdu.test.tsx

dom.localStorage.setItem('nuphos.locale', 'ur')

const { SavedAnswers } = await import('./SavedAnswers')

beforeEach(resetServer)
afterEach(unmount)

test('Urdu reads right to left, with the person’s words in their own direction', async () => {
  await render(<SavedAnswers teamId={'t'.repeat(24)} />)
  expect(document.documentElement.dir).toBe('rtl')
  expect(text()).toContain('محفوظ جواب')
  expect(body.querySelectorAll('li [dir=auto]').length).toBeGreaterThan(0)
  expect(body.innerHTML).not.toMatch(/(?:^|[ "])(?:ml|mr|pl|pr|left|right)-\d/u)
})
