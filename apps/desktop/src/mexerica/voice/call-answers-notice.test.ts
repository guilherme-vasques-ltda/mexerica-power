import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'

import { englishText } from '../../i18n/languages.ts'

const NOTICE =
  "In a call, the Bot's spoken answers go to the voice provider of your key. They may quote the conversation, files and tool results."
const apps = join(import.meta.dirname, '../../../..')
const read = (path: string) => readFileSync(join(apps, path), 'utf8')

test('the Voice screen of every app says what the spoken answers may carry, in every language', () => {
  const locales = join(apps, 'desktop/src/i18n/locales')
  const desktop = readdirSync(locales).map((file) => {
    const words = JSON.parse(readFileSync(join(locales, file), 'utf8')) as Record<string, string>

    return words[NOTICE]
  })
  const res = join(apps, 'android/app/src/main/res')
  const android = readdirSync(res)
    .filter((folder) => /^values(-(?!night)|$)/u.test(folder))
    .map((folder) => readFileSync(join(res, folder, 'strings_mexerica_voice.xml'), 'utf8'))
    .map((xml) => /<string name="mexerica_voice_call_answers">(.+)<\/string>/u.exec(xml)?.[1])
  const catalog = JSON.parse(read('ios/Shared/Localizable.xcstrings')) as {
    strings: Record<string, { localizations?: Record<string, { stringUnit: { value: string } }> }>
  }
  const ios = Object.values(catalog.strings[NOTICE]?.localizations ?? {}).map(
    (entry) => entry.stringUnit.value,
  )

  assert.equal(desktop.length, 20)
  assert.equal(android.length, 22)
  assert.equal(ios.length, 21)
  assert.equal(catalog.strings[NOTICE]?.localizations?.en?.stringUnit.value, englishText(NOTICE))
  for (const text of [...desktop, ...android, ...ios]) assert.ok(text && text.length > 40)
  assert.ok(read('desktop/src/mexerica/voice/VoiceSettingsSection.tsx').includes(NOTICE))
  assert.ok(read('ios/nuphos-ios/Mexerica/Voice/VoiceSettingsView.swift').includes(NOTICE))
  assert.ok(
    read('android/app/src/main/java/ai/nuphos/android/mexerica/voice/VoiceSettings.kt').includes(
      'R.string.mexerica_voice_call_answers',
    ),
  )
})
