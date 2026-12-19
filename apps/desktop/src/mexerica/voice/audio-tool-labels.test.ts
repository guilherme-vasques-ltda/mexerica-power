import assert from 'node:assert/strict'
import test from 'node:test'

import { loadAllLocalesForTest } from '../../i18n/loadAllLocalesForTest.ts'
import { toolDisplayName } from '../tool-labels.ts'

const MESSAGES = loadAllLocalesForTest()

test('the audio tools are shown by translated labels, never their names', () => {
  const labels = {
    voice_speech: 'Make speech audio',
    voice_sound_effect: 'Make a sound effect',
    voice_clean_audio: 'Clean up a recording',
    voice_audio_guide: 'Read the audio tools guide',
  }

  for (const [tool, label] of Object.entries(labels)) {
    assert.equal(toolDisplayName(`mcp__nuphos-tools__${tool}`), label)
    for (const [code, messages] of Object.entries(MESSAGES))
      assert.ok(messages[label], `${code}: ${label}`)
  }
  assert.equal(MESSAGES['pt-BR']['Make speech audio'], 'Gerar áudio com fala')
})
