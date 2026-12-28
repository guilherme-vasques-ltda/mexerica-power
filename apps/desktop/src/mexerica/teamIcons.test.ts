// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { teamIconSvg } from './renderTeamIcon.ts'
import { DEFAULT_TEAM_ICON, TEAM_ICON_STROKE, TEAM_ICONS } from './teamIcons.ts'

test('team icons have unique ids, and the person is the default', () => {
  assert.equal(new Set(TEAM_ICONS.map((icon) => icon.id)).size, TEAM_ICONS.length)
  assert.equal(DEFAULT_TEAM_ICON.id, 'person')
})

test('each icon is drawn as a thin stroke in the neutral colour', async () => {
  for (const icon of TEAM_ICONS) {
    const svg = await teamIconSvg(icon.id)

    assert.match(svg, /^<svg[^>]*xmlns="http:\/\/www\.w3\.org\/2000\/svg"/)
    assert.ok(svg.includes(`stroke="${TEAM_ICON_STROKE}"`), icon.id)
    assert.ok(svg.includes('width="128"'), icon.id)
  }
})
