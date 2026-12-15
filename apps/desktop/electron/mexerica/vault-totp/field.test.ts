import assert from 'node:assert/strict'
import { test } from 'node:test'

import { fieldRefusal } from './field.ts'

import type { FieldFacts } from './field.ts'

const ORIGIN = 'https://login.example.com'
const base: FieldFacts = {
  tag: 'input',
  type: 'text',
  autocomplete: 'one-time-code',
  topFrame: true,
  connected: true,
  visible: true,
  readOnly: false,
  disabled: false,
  contentEditable: false,
  focusedByPerson: true,
  maxLength: -1,
  otherCodeInputs: 0,
  formAction: null,
}

test('takes a password input, or a one-time-code text, tel or password input', () => {
  assert.equal(fieldRefusal({ ...base, type: 'password', autocomplete: '' }, ORIGIN, 6), null)
  for (const type of ['text', 'tel', 'password'])
    assert.equal(fieldRefusal({ ...base, type }, ORIGIN, 6), null, type)
  assert.equal(fieldRefusal({ ...base, autocomplete: 'section-a one-time-code' }, ORIGIN, 6), null)
  assert.equal(fieldRefusal({ ...base, formAction: `${ORIGIN}/verify` }, ORIGIN, 8), null)
})

test('refuses every other target', () => {
  const refused: [Partial<FieldFacts>, string][] = [
    [{ tag: 'textarea' }, 'not_an_input'],
    [{ type: 'email' }, 'not_a_code_field'],
    [{ type: 'text', autocomplete: 'off' }, 'not_a_code_field'],
    [{ type: 'number' }, 'not_a_code_field'],
    [{ type: 'hidden' }, 'not_a_code_field'],
    [{ topFrame: false }, 'frame'],
    [{ connected: false }, 'hidden'],
    [{ visible: false }, 'hidden'],
    [{ readOnly: true }, 'not_editable'],
    [{ disabled: true }, 'not_editable'],
    [{ contentEditable: true }, 'not_editable'],
    [{ focusedByPerson: false }, 'not_chosen'],
    [{ maxLength: 1 }, 'segmented'],
    [{ maxLength: 5 }, 'segmented'],
    [{ otherCodeInputs: 1 }, 'ambiguous'],
    [{ formAction: 'https://evil.example/steal' }, 'form_elsewhere'],
    [{ formAction: 'http://login.example.com/verify' }, 'form_elsewhere'],
    [{ formAction: ['javascript', 'void(0)'].join(':') }, 'form_elsewhere'],
  ]

  for (const [change, reason] of refused)
    assert.equal(fieldRefusal({ ...base, ...change }, ORIGIN, 6), reason, JSON.stringify(change))
})
