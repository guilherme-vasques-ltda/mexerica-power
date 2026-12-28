// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import test from 'node:test'

import { parseInstantCommand } from '../instant.ts'
import { withoutFillers } from './fillers.ts'

const kind = (text: string) => parseInstantCommand(withoutFillers(text))

test('everyday ways of scrolling, zooming and going back are commands', () => {
  const scroll = (direction: string, amount = 3) => ({
    kind: 'scroll',
    direction,
    unit: 'notches',
    amount,
  })

  for (const text of ['rola pra baixo', 'desce', 'desce mais', 'pode descer', 'scroll down more'])
    assert.deepEqual(kind(text), scroll('down'), text)
  for (const text of ['sobe', 'sobe mais', 'pode subir', 'can you scroll up?'])
    assert.deepEqual(kind(text), scroll('up'), text)
  assert.deepEqual(kind('desce um pouco'), scroll('down', 1))
  assert.deepEqual(kind('sobe mais um pouquinho'), scroll('up', 1))
  assert.deepEqual(kind('scroll down a little'), scroll('down', 1))
  for (const text of ['dá zoom', 'da um zoom', 'pode dar zoom'])
    assert.deepEqual(kind(text), { kind: 'zoom', action: 'in' }, text)
  assert.deepEqual(kind('tira o zoom'), { kind: 'zoom', action: 'reset' })
  for (const text of ['volta', 'pode voltar', 'volta uma página'])
    assert.deepEqual(kind(text), { kind: 'history', action: 'back' }, text)
})

test('the words around the name of an app are not its name', () => {
  for (const text of [
    'abre o Chrome pra mim',
    'abre o Chrome para mim, por favor',
    'pode abrir o Chrome pra mim?',
    'abre aí o Chrome',
    'abre o Chrome aí',
    'abre aí o Chrome pra mim',
    'can you open Chrome for me?',
  ])
    assert.deepEqual(kind(text), { kind: 'open_app', app: 'Chrome' }, text)
  assert.equal(parseInstantCommand('abre mexerica.app pra mim')?.kind, 'open_url')
  assert.deepEqual(kind('abre "Para mim"'), { kind: 'open_app', app: 'Para mim' })
  for (const text of ['abre pra mim', 'abre aí', 'abre aí pra mim', 'open for me'])
    assert.equal(kind(text), null, text)
})

test('asking for it nicely opens it, and a real question stays a question', () => {
  assert.equal(withoutFillers('pode abrir o YouTube'), 'abrir o YouTube')
  assert.equal(withoutFillers('Você pode abrir o Notas?'), 'abrir o Notas')
  assert.equal(withoutFillers('can you open Notes'), 'open Notes')
  for (const text of [
    'pode abrir',
    'pode ser',
    'pode clicar em Enviar?',
    'pode abrir o Notas e depois fechar',
    'pode não abrir o Notas',
    'can you explain this screen?',
    'é possível abrir isto',
    'rola?',
    'tá sem som',
  ])
    assert.equal(withoutFillers(text), text)
})
