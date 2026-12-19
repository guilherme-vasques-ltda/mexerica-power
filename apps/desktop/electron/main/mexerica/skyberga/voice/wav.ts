// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// In-memory mono 16-bit PCM WAV codec for deterministic local voice replay tests (zero disk I/O).
import { VOICE_LIMITS } from '../../../../../../../packages/skyberga/src/quick.ts'

/** Encodes mono 16-bit PCM into an in-memory RIFF/WAV buffer for deterministic replay tests. */
export function encodePcm16Wav(
  samples: Int16Array,
  sampleRate: number = VOICE_LIMITS.sampleRateHz,
): Uint8Array {
  const dataBytes = samples.length * 2
  const out = new Uint8Array(44 + dataBytes)
  const view = new DataView(out.buffer)
  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) out[offset + i] = s.charCodeAt(i)
  }

  writeStr(0, 'RIFF')
  view.setUint32(4, 36 + dataBytes, true)
  writeStr(8, 'WAVE')
  writeStr(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  writeStr(36, 'data')
  view.setUint32(40, dataBytes, true)
  for (let i = 0; i < samples.length; i++) view.setInt16(44 + i * 2, samples[i]!, true)

  return out
}

/** Decodes an in-memory mono 16-bit PCM WAV buffer without touching the filesystem. */
export function decodePcm16Wav(wav: Uint8Array): { sampleRate: number; samples: Int16Array } {
  if (wav.byteLength < 44) throw new Error('Invalid WAV buffer: too short')
  const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength)
  const tag = (offset: number) =>
    String.fromCharCode(wav[offset]!, wav[offset + 1]!, wav[offset + 2]!, wav[offset + 3]!)

  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new Error('Invalid WAV header')
  const audioFormat = view.getUint16(20, true)
  const channels = view.getUint16(22, true)
  const sampleRate = view.getUint32(24, true)
  const bitsPerSample = view.getUint16(34, true)

  if (audioFormat !== 1 || channels !== 1 || bitsPerSample !== 16) {
    throw new Error('Expected mono 16-bit PCM WAV')
  }
  const dataSize = Math.min(view.getUint32(40, true), wav.byteLength - 44)
  const count = Math.floor(dataSize / 2)
  const samples = new Int16Array(count)

  for (let i = 0; i < count; i++) samples[i] = view.getInt16(44 + i * 2, true)

  return { sampleRate, samples }
}
