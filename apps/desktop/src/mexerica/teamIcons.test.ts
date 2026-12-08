// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { loadAllLocalesForTest } from '../i18n/loadAllLocalesForTest.ts'

import { canRenderTeamIcon, renderTeamIcon, teamIconSvg } from './renderTeamIcon.ts'
import { DEFAULT_TEAM_ICON, TEAM_ICON_STROKE, TEAM_ICONS } from './teamIcons.ts'

const MESSAGES = loadAllLocalesForTest()

test('there are eight team icons with unique ids, person first and the default', () => {
  assert.equal(TEAM_ICONS.length, 8)
  assert.equal(new Set(TEAM_ICONS.map((icon) => icon.id)).size, 8)
  assert.equal(TEAM_ICONS[0].id, 'person')
  assert.equal(DEFAULT_TEAM_ICON.id, 'person')
})

test("every team icon's text is translated in every locale", () => {
  for (const icon of TEAM_ICONS) {
    // The label is the text in the app's language (English under test).
    assert.equal(icon.label(), icon.text)
    for (const [code, messages] of Object.entries(MESSAGES))
      assert.ok(messages[icon.text], `${code} has no translation for "${icon.text}"`)
  }
})

test('each icon is drawn as a thin stroke in the neutral colour', async () => {
  for (const icon of TEAM_ICONS) {
    const svg = await teamIconSvg(icon.id)

    assert.match(svg, /^<svg[^>]*xmlns="http:\/\/www\.w3\.org\/2000\/svg"/)
    assert.ok(svg.includes(`stroke="${TEAM_ICON_STROKE}"`), icon.id)
    assert.ok(svg.includes('width="128"'), icon.id)
  }
})

test(
  'renderTeamIcon returns PNG bytes',
  { skip: canRenderTeamIcon() ? false : 'no canvas in this runtime: drawing needs the app' },
  async () => {
    const bytes = await renderTeamIcon('person')

    assert.deepEqual([...bytes.slice(0, 4)], [0x89, 0x50, 0x4e, 0x47])
  },
)
