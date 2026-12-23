// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

// Deleting a team deletes its computers at once and part of its data after 30 days. Nothing erases
// its conversations yet and support cannot bring it back, so both lines of the copy say what stays
// and neither promises the rest.
const says = [
  /Computers added from Mexerica in this team are permanently deleted/g,
  /After 30 days, part of its data is deleted/g,
  /Conversations, messages and the keys of some connected services stay stored/g,
]

test('team deletion copy says what deletion does', () => {
  const source = readFileSync(new URL('./DangerZone.tsx', import.meta.url), 'utf8')

  for (const claim of says) assert.equal(source.match(claim)?.length, 2, String(claim))
  assert.doesNotMatch(source, /permanently destroyed|recover or export/)
})
