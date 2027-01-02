import assert from 'node:assert/strict'
import { test } from 'node:test'

import { readPasted } from './pasted.ts'

test('reads NAME=value lines as an .env file has them', () => {
  const text =
    '# loja\r\nLOJA=abc=1==\r\n\r\nexport BANCO = "a b # c" # teste\nPIX=\'x\'\nmeu.token-2=z#1'

  assert.deepEqual(readPasted(text), {
    keys: [
      { name: 'LOJA', value: 'abc=1==' },
      { name: 'BANCO', value: 'a b # c' },
      { name: 'PIX', value: 'x' },
      { name: 'meu.token-2', value: 'z#1' },
    ],
    repeated: [],
    unread: [],
  })
})

test('a repeated name is left out whole, and a line it cannot read is told by number only', () => {
  const read = readPasted(
    'A=1\nA=2\nB=3\nsegredo solto\nC=\nD="aberta\nE=1 # nota\n=sem\n__proto__x=1\nA B=1',
  )

  assert.deepEqual(read, {
    keys: [{ name: 'B', value: '3' }],
    repeated: ['A'],
    unread: [4, 5, 6, 7, 8, 9, 10],
  })
  assert.doesNotMatch(JSON.stringify(read), /segredo/)
})
