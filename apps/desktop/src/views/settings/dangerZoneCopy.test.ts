// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

// Deleting a team deletes its computers at once; the server erases the rest of
// its data after 30 days, so both lines of the copy say both.
const says = [
  /Computers added from Nuphos in this team are permanently deleted/g,
  /kept for 30 days/g,
]

test('team deletion copy says what deletion does', () => {
  const source = readFileSync(new URL('./DangerZone.tsx', import.meta.url), 'utf8')

  for (const claim of says) assert.equal(source.match(claim)?.length, 2, String(claim))
})
