import type { Recording } from './dictation-take.ts'

/**
 * Muse reads 16 or 24 kHz; 16 kHz keeps ten minutes, its longest take, near 19 MB, under the
 * server's upload limit.
 */
export const MUSE_RATE = 16_000

/** Mono 16-bit PCM samples in a RIFF/WAVE file, the only audio Muse reads. */
export function pcmWav(samples: Float32Array, rate = MUSE_RATE): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(44 + samples.length * 2)
  const view = new DataView(bytes.buffer)
  const text = (at: number, value: string) => {
    for (let i = 0; i < value.length; i++) bytes[at + i] = value.charCodeAt(i)
  }

  text(0, 'RIFF')
  view.setUint32(4, 36 + samples.length * 2, true)
  text(8, 'WAVE')
  text(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, rate, true)
  view.setUint32(28, rate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  text(36, 'data')
  view.setUint32(40, samples.length * 2, true)
  for (const [i, sample] of samples.entries()) {
    const clamped = Math.max(-1, Math.min(1, sample))

    view.setInt16(44 + i * 2, clamped < 0 ? clamped * 0x80_00 : clamped * 0x7f_ff, true)
  }

  return bytes
}

/**
 * The take decoded and mixed down to mono at 16 kHz by the browser's own audio engine, on this
 * computer, so Muse gets the WAV it reads without any other program.
 */
export async function museWav(file: Recording): Promise<Recording> {
  const decoder = new AudioContext()
  let decoded: AudioBuffer

  try {
    decoded = await decoder.decodeAudioData(Uint8Array.from(file.bytes).buffer)
  } finally {
    void decoder.close()
  }
  const frames = Math.max(1, Math.ceil(decoded.duration * MUSE_RATE))
  const mixer = new OfflineAudioContext(1, frames, MUSE_RATE)
  const source = mixer.createBufferSource()

  source.buffer = decoded
  source.connect(mixer.destination)
  source.start()
  const mono = await mixer.startRendering()

  return {
    filename: 'dictation.wav',
    bytes: pcmWav(mono.getChannelData(0)),
    contentType: 'audio/wav',
  }
}
