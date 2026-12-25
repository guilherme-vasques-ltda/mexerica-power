import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import { BOT_AVATARS } from './botAvatars.ts'

test('every one of the 29 characters is a distinct vector asset', () => {
  assert.equal(new Set(BOT_AVATARS).size, 29)
  for (const name of BOT_AVATARS) {
    const svg = readFileSync(new URL(`../../public/bot-avatars/${name}`, import.meta.url), 'utf8')

    assert.match(svg, /viewBox="0 0 256 256"/)
    assert.doesNotMatch(svg, /<image|<script|onload=|data:image/)
  }
})
