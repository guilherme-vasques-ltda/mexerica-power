import { pcmWav } from '../../voice/muse-wav.ts'

const rate = 24_000

// GOMO uses an eight-second animation clock. Stretch the cue positions with
// the picture, keeping individual pops and swishes short at every duration.
export function motionEffects(seconds: number): Blob {
  if (!Number.isInteger(seconds) || seconds < 4 || seconds > 30)
    throw new RangeError('Invalid duration')
  const samples = new Float32Array(rate * seconds)
  const at = (frame: number) => Math.round((samples.length * frame) / 240)

  function pop(frame: number, frequency: number, decay: number, gain: number) {
    const start = at(frame)

    for (let i = 0; i < 8 * decay * rate; i++) {
      const t = i / rate
      const phase = frequency * (t + 0.03 * (1 - Math.exp(-t / 0.012)))
      const envelope = Math.min(1, t / 0.002) * Math.exp(-t / decay)

      samples[start + i] += gain * envelope * Math.sin(2 * Math.PI * phase)
    }
  }

  function swish(frame: number, gain: number) {
    const center = at(frame)
    const radius = Math.round(0.16 * rate)
    let seed = frame
    let air = 0

    for (let i = -radius; i <= radius; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      const x = i / radius

      air += (0.24 + 0.2 * x) * (seed / 2147483648 - 1 - air)
      samples[center + i] += air * gain * (1 - x * x) ** 2
    }
  }

  pop(7, 290, 0.024, 0.52)
  pop(15, 105, 0.046, 0.62)
  swish(54, 0.49)
  pop(70, 95, 0.06, 0.68)
  pop(90, 410, 0.014, 0.29)
  pop(98, 335, 0.018, 0.33)
  swish(126, 0.32)
  swish(163, 0.55)
  pop(179, 185, 0.04, 0.65)
  pop(192, 740, 0.006, 0.34)

  return new Blob([pcmWav(samples, rate)], { type: 'audio/wav' })
}
