// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'

import type { UserInfo } from '../../types'

const dom = new Window()

Object.defineProperty(globalThis, 'sessionStorage', {
  value: dom.sessionStorage,
  configurable: true,
})
const updated: unknown[] = []
const changed: string[] = []
const notices: string[] = []
let rejected = false

mock.module('../../api', () => ({
  api: {
    authUpdateProfile: async (input: unknown) => {
      updated.push(input)
      if (rejected) throw new Error('unavailable')

      return { name: 'Ana Silva' }
    },
  },
}))
mock.module('../../components/ui/toast', () => ({
  toast: { info: (text: string) => notices.push(text) },
}))
mock.module('../../i18n', () => ({
  locale: 'pt-BR',
  setLocale: (code: string) => changed.push(code),
  t: (text: string) => text,
}))
const { changeLanguage, showLocalLanguageNotice } = await import('./language')
const previous = { name: 'Ana', username: 'ana' } as UserInfo

test('changing the language sends no cached name or picture and receives the latest profile', async () => {
  const saved: string[] = []

  await changeLanguage('zh-CN', previous, (next) => saved.push(next.name))
  assert.deepEqual(updated, [{ language: 'zh-Hans' }])
  assert.deepEqual(saved, ['Ana Silva'])
  assert.deepEqual(changed, ['zh-CN'])
})

test('a local-only choice is announced exactly once after the language reload', async () => {
  rejected = true
  await changeLanguage('pt-BR', previous)
  assert.equal(changed.at(-1), 'pt-BR')
  showLocalLanguageNotice()
  showLocalLanguageNotice()
  assert.deepEqual(notices, ['Language changed only on this computer.'])
})
