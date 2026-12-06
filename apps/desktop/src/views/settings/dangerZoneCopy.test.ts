// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

// Deleting a team deletes its computers at once; the server erases the rest of
// its data after 30 days, so the copy says both and nothing else.
const says = [/Computers added from Nuphos in this team are permanently deleted/, /kept for 30 days/]

test('team deletion copy says what deletion does', () => {
  const lines = readFileSync(new URL('./DangerZone.tsx', import.meta.url), 'utf8')
    .split('\n')
    .filter((line) => /delete[sd]? .*team|team is removed/i.test(line))

  assert.equal(lines.length, 2)
  for (const line of lines) {
    for (const claim of says) assert.match(line, claim, line.trim().slice(0, 120))
  }
})
