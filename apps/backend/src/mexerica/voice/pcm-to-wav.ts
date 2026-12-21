/** A 16-bit mono PCM buffer with the WAV header players need. */
export function pcmToWav(pcm: Uint8Array, sampleRate = 24_000): Uint8Array<ArrayBuffer> {
  const header = new DataView(new ArrayBuffer(44))
  const ascii = (offset: number, text: string) =>
    Array.from(text).forEach((char, i) => header.setUint8(offset + i, char.charCodeAt(0)))

  ascii(0, 'RIFF')
  header.setUint32(4, 36 + pcm.length, true)
  ascii(8, 'WAVE')
  ascii(12, 'fmt ')
  header.setUint32(16, 16, true)
  header.setUint16(20, 1, true)
  header.setUint16(22, 1, true)
  header.setUint32(24, sampleRate, true)
  header.setUint32(28, sampleRate * 2, true)
  header.setUint16(32, 2, true)
  header.setUint16(34, 16, true)
  ascii(36, 'data')
  header.setUint32(40, pcm.length, true)
  const wav = new Uint8Array(44 + pcm.length)

  wav.set(new Uint8Array(header.buffer), 0)
  wav.set(pcm, 44)

  return wav
}
