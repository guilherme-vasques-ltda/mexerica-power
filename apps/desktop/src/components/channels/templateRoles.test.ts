import assert from 'node:assert/strict'
import { test } from 'node:test'

import { derivedMexeriquinha, isMexeriquinha } from '../../mexerica/mexeriquinhas.ts'

import { templateRole } from './templateRoles.ts'

test('a template wears a Mexeriquinha: its own role, the one it names, or a default', () => {
  // The shared catalog's guide still names an old character; the app shows a role instead.
  assert.equal(templateRole({ id: 'nuphos-guide', avatar: '14-napoleon.svg' }), 'pomita')
  // A template that already names a Mexeriquinha keeps it.
  assert.equal(templateRole({ id: 'nuphos-guide', avatar: 'codaba' }), 'codaba')
  assert.equal(templateRole({ id: 'some-template', avatar: 'base' }), 'base')
  // An unknown template gets a default role its id picks, the same every time.
  const role = templateRole({ id: 'some-template', avatar: '07-ada.svg' })

  assert.equal(role, derivedMexeriquinha('some-template'))
  assert.ok(isMexeriquinha(role))
})
