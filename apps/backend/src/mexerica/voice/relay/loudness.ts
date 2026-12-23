/** The highest sample of 16-bit little-endian PCM. */
export function peak(pcm: Uint8Array) {
  const samples = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength)
  let top = 0

  for (let at = 0; at + 1 < pcm.byteLength; at += 2)
    top = Math.max(top, Math.abs(samples.getInt16(at, true)))

  return top
}

/** GPT-Live sends audio without a pause, zeros while it says nothing; its voice is far louder. */
const QUIET_PEAK = 64
/** The silence kept after its voice, in seconds: the pauses inside a sentence. */
const QUIET_KEPT = 0.2

/** Whether each piece of a provider's audio is its voice, or a pause in it, and not its silence. */
export function voiceOnly(rate: number) {
  let quiet = Infinity

  return (pcm: Uint8Array) => {
    quiet = peak(pcm) < QUIET_PEAK ? quiet + pcm.byteLength : 0

    return quiet <= rate * 2 * QUIET_KEPT
  }
}
