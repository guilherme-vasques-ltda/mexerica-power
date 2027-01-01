import assert from 'node:assert/strict'
import test from 'node:test'
import { cornerCommand } from './commands.ts'

test('corner requests never fall back to the personal browser or the planner', () => {
  assert.equal(cornerCommand('Open the browser'), null)
  assert.deepEqual(cornerCommand('Navegador no canto: abrir https://example.org'), {
    kind: 'open',
    url: 'https://example.org',
  })
  for (const action of ['pagar', 'enviar reserva', 'apagar reserva'])
    assert.deepEqual(cornerCommand(`Navegador no canto: ${action}`), { kind: 'handoff' })
  assert.deepEqual(cornerCommand('Navegador no canto: open http://example.org'), {
    kind: 'unsupported',
  })
  assert.deepEqual(cornerCommand('Navegador no canto: apagar os dados'), { kind: 'clear' })
})

test('the local editor accepts one named field and a literal value', () => {
  assert.deepEqual(cornerCommand('Corner browser: fill "City" = "Test City"'), {
    kind: 'fill',
    label: 'City',
    value: 'Test City',
  })
  assert.deepEqual(cornerCommand('Corner browser: click "Availability"'), {
    kind: 'link',
    label: 'Availability',
  })
  assert.deepEqual(cornerCommand('Navegador no canto: marcar "Terça" em "Segundo"'), {
    kind: 'check',
    label: 'Terça',
    group: 'Segundo',
  })
  assert.deepEqual(cornerCommand('Corner browser: fill "City" = "Test City" and send'), {
    kind: 'unsupported',
  })
})
