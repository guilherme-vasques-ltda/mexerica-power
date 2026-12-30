import assert from 'node:assert/strict'
import test from 'node:test'
import { lessonTrial } from './lesson-cue.ts'
test('checks a cue, flags an approved example, and never scores missing or contradictory evidence', () => {
  assert.equal(lessonTrial('proposta', 'Enviar proposta hoje', 'Convite aprovado'), 'match')
  assert.equal(lessonTrial('PROPOSTA', 'Convite aprovado', 'Enviar proposta hoje'), 'false-alarm')
  assert.equal(lessonTrial('enviar', 'Enviar proposta hoje', 'Enviar convite'), 'false-alarm')
  assert.equal(lessonTrial('proposta', 'contraproposta', 'convite'), 'inconclusive')
  assert.equal(lessonTrial('a+b', 'a+b', 'aaab'), 'match')
  assert.equal(lessonTrial('proposta', 'proposta', ''), 'inconclusive')
  assert.equal(lessonTrial('proposta', ' Proposta', 'proposta'), 'inconclusive')
})
