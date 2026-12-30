import assert from 'node:assert/strict'
import { test } from 'node:test'

import { photoMarker } from '../decision-answer-files/photoText.ts'

import { reviewAfterEdit } from './review.ts'

import type { ReviewAction } from './review.ts'

const old = 'friday morning'
const photo = photoMarker('12345678-1234-1234-1234-123456789abc')
const another = photoMarker('abcdef01-1234-1234-1234-123456789abc')
const cases: [string, ReviewAction | undefined, string, string, boolean][] = [
  ['click the words', 'click', old, old, true],
  ['type another name', 'words', old, 'Ada', true],
  ['paste words', 'words', old, `${old} for Ada`, true],
  ['cut words', 'words', old, 'friday', true],
  ['delete all words', 'words', old, '', true],
  ['finish dictation for this question', 'words', old, `${old} Ada`, true],
  ['add spaces or a line break', 'words', old, ' friday \n  mor ning ', false],
  ['focus or reopen', undefined, old, old, false],
  ['pick an option', 'option', old, old, false],
  ['return to Other', undefined, old, old, false],
  ['edit a different answer', undefined, old, old, false],
  ['paste a photo', 'earlier', old, `${old} ${photo}`, false],
  ['replace a photo', 'earlier', `${old} ${photo}`, `${old} ${another}`, false],
  ['move a photo', 'words', `${old} ${photo}`, `friday ${photo} morning`, false],
  ['complete a photo upload', 'earlier', `${old} ${photo}`, `${old} ${photo}`, false],
  ['remove a photo', 'words', `${old} ${photo} `, old, false],
  ['attach a document', undefined, old, old, false],
  ['receive an earlier dictation', 'earlier', old, `${old} tomorrow`, false],
]

for (const [label, action, before, after, confirms] of cases) {
  test(`word review: ${label}`, () => {
    assert.equal(reviewAfterEdit('confirm', action, before, after), confirms ? null : 'confirm')
  })
}

test('returning to earlier words does not undo a completed review', () => {
  const reviewed = reviewAfterEdit('confirm', 'words', old, 'Ada')

  assert.equal(reviewAfterEdit(reviewed, 'words', 'Ada', old), null)
})
