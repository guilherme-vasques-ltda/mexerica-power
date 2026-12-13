import assert from 'node:assert/strict'
import { test } from 'node:test'

import { Window } from 'happy-dom'

import { detectSecret, replaceInEditor } from './detectSecret.ts'

// Built at run time, so no scanner reads a key shape in this file.
const openAi = ['sk', 'proj', 'Ab3dEf6hIj9kLm2nOp5qRs8tUv'].join('-')
const github = ['ghp', 'Ab3dEf6hIj9kLm2nOp5qRs8tUv1wXy4zZ7'].join('_')
const random = ['Qz8', 'Lm2Xv9', 'Rt4Kp7Wn1', 'Bs6Hj3Yd5', 'Fc0Gu'].join('')

test('a known key is found, with the name its Vault item would get', () => {
  assert.deepEqual(detectSecret(`aqui a chave ${openAi} pra usar`), {
    value: openAi,
    suggestedName: 'OPENAI_API_KEY',
  })
  assert.equal(detectSecret(`token: ${github}`)?.suggestedName, 'GITHUB_TOKEN')
})

test('a long random-looking run is a key too', () => {
  assert.deepEqual(detectSecret(`boat_api_key ${random}`), {
    value: random,
    suggestedName: 'API_KEY',
  })
})

test('ordinary text, a commit, a path and an address are not keys', () => {
  for (const text of [
    'quero salvar uma key no cofre, nome boat_api_key',
    'o commit 8b808e6d8c0f3b0a4a1f2e3d4c5b6a79881726354 já entrou',
    'abra /Users/someone/Projects/MexericaPowerDesktopBuild2026/src/main.ts',
    'veja https://example.com/ResetPasswordTokenAb3dEf6hIj9kLm2nOp5qRs8',
    'CONSTANT_NAME_WITH_MANY_WORDS_IN_UPPER_CASE_ONLY',
  ])
    assert.equal(detectSecret(text), null, text)
})

test('the composer then names the item where the value was', () => {
  const document = new Window().document
  const editor = document.createElement('div')

  editor.innerHTML = `<p>use esta: ${random}</p>`
  assert.equal(replaceInEditor(editor as unknown as Node, random, 'BOAT_API_KEY'), true)
  assert.equal(editor.textContent, 'use esta: BOAT_API_KEY')
  editor.innerHTML = `<p>${random.slice(0, 10)}<b>${random.slice(10)}</b></p>`
  assert.equal(replaceInEditor(editor as unknown as Node, random, 'BOAT_API_KEY'), false)
  assert.equal(editor.textContent, random)
})
