import { parseVoiceCapabilities, voiceUnavailable } from '../../src/mexerica/voice/contract.ts'
import { call } from '../atlas/client.ts'

export async function readVoiceCapabilities() {
  try {
    return parseVoiceCapabilities(await call('GET', '/mexerica-voice/capabilities'))
  } catch (err) {
    if (voiceUnavailable(err)) return null
    throw err
  }
}

/** The calls the Desktop window makes for voice; registered with the app's other channels. */
export const voiceChannels = {
  'mexerica:voiceCapabilities': () => readVoiceCapabilities(),
}
