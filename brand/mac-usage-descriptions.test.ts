// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'

import desktop from './desktop-builder.mjs'
import { infoPlistStrings, macUsageDescriptions } from './mac-usage-descriptions.mjs'

const root = new URL('../', import.meta.url)
const build = JSON.parse(readFileSync(new URL('apps/desktop/package.json', root), 'utf8')).build
const languages = readFileSync(new URL('apps/desktop/src/i18n/languages.ts', root), 'utf8')
const KEYS = [
  'NSCalendarsFullAccessUsageDescription',
  'NSRemindersFullAccessUsageDescription',
  'NSContactsUsageDescription',
  'NSAppleEventsUsageDescription',
]

test('every app language has the Mac usage descriptions, and its InfoPlist.strings matches them', () => {
  const codes = [...languages.matchAll(/\{ code: '([\w-]+)'/gu)].map((match) => match[1])
  const lprojs = codes.map((code) => code.replace('-', '_'))

  assert.ok(codes.length >= 10)
  assert.deepEqual(Object.keys(macUsageDescriptions).sort(), [...lprojs].sort())
  for (const lproj of lprojs) {
    assert.deepEqual(Object.keys(macUsageDescriptions[lproj]), KEYS, lproj)
    if (lproj === 'en') continue
    const file = new URL(`mac-info-plist/${lproj}.lproj/InfoPlist.strings`, import.meta.url)

    assert.equal(readFileSync(file, 'utf8'), infoPlistStrings(macUsageDescriptions[lproj]), lproj)
  }
  assert.deepEqual(
    readdirSync(new URL('mac-info-plist/', import.meta.url)).sort(),
    lprojs
      .filter((lproj) => lproj !== 'en')
      .map((lproj) => `${lproj}.lproj`)
      .sort(),
  )
})

test('the Mac app ships the device-apps helper and says why it asks, keeping the Apple Events purpose', () => {
  const english = macUsageDescriptions.en

  assert.ok(desktop.mac.binaries.includes('Contents/Resources/local-runtime/device-apps-helper'))
  for (const key of KEYS.slice(0, 3)) assert.equal(desktop.mac.extendInfo[key], english[key])
  assert.equal(
    build.mac.extendInfo.NSAppleEventsUsageDescription,
    english.NSAppleEventsUsageDescription,
  )
  assert.match(
    english.NSAppleEventsUsageDescription,
    /notify Computer Use when an agent turn ends/u,
  )
  assert.doesNotMatch(JSON.stringify(macUsageDescriptions), /nuphos/iu)
  const entitlements = readFileSync(
    new URL('apps/desktop/build/entitlements.mac.plist', root),
    'utf8',
  )

  assert.match(entitlements, /com\.apple\.security\.personal-information\.calendars/u)
  assert.match(entitlements, /com\.apple\.security\.personal-information\.addressbook/u)
})
