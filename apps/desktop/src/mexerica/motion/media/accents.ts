import type { Production } from '../productionTypes.ts'
import type { SoundCue } from './mix.ts'

export type Accent = { at: number; kind: 'musica' | 'efeito'; strength: number }
type Track = Pick<AudioBuffer, 'numberOfChannels' | 'getChannelData' | 'sampleRate'>

// Reuse the mixer's decoded channels while they are in memory.
export function collectAccents(plan: Production, accents: Accent[]) {
  if (plan.estilo && plan.estilo !== 'samba') return

  return (id: string, source: Track, cuts: SoundCue[]) => {
    const kind = plan.ativos.find((a) => a.id === id)?.tipo

    if (kind !== 'musica' && kind !== 'efeito') return
    const channels = Array.from({ length: source.numberOfChannels }, (_, i) =>
      source.getChannelData(i),
    )

    accents.push(...findAccents(channels, source.sampleRate, kind, cuts))
  }
}

// Follow each cut in playback order, including reverse playback. Accumulate
// power across channels instead of folding to mono, which can cancel a hit.
function envelope(channels: Float32Array[], rate: number, cue: SoundCue, hop: number) {
  const offset = Math.round(cue.corte * rate)
  const start = Math.round(cue.inicio * rate)
  const length = Math.round((cue.inicio + cue.duracao) * rate) - start
  const count = Math.min(length, channels[0].length - offset)
  const size = Math.max(0, Math.ceil(count / hop))
  const power = new Float32Array(size)
  const edge = new Float32Array(size)
  const attack = Math.round((cue.ataque ?? 0.005) * rate)
  const release = Math.round((cue.cauda ?? 0.02) * rate)

  for (const [index, pcm] of channels.entries()) {
    const pan = channels.length === 1 ? 0 : (cue.pan ?? 0)
    const weight = (cue.ganho ** 2 * (1 + (index ? pan : -pan))) / (channels.length * hop)
    let previous = 0

    for (let i = 0; i < count; i++) {
      const b = Math.floor(i / hop)
      const pos = cue.reverso ? pcm.length - 1 - offset - i : offset + i
      const fade = Math.min(1, attack ? i / attack : 1, release ? (count - 1 - i) / release : 1)
      const sample = pcm[pos] * fade

      power[b] += sample * sample * weight
      if (i) edge[b] += (sample - previous) ** 2 * weight
      previous = sample
    }
  }

  return { power, edge, start, hop, rate }
}

// Compare a 10 ms attack to the preceding 60 ms. For a cut that
// starts mid-sound, use the following bed to avoid fabricating a downbeat.
function rise(values: Float32Array, i: number) {
  const start = i < 4 ? i + 4 : Math.max(0, i - 12)
  const end = i < 4 ? Math.min(start + 12, values.length) : i
  let sum = 0

  for (let j = start; j < end; j++) sum += values[j]
  const floor = Math.sqrt(sum / Math.max(1, end - start))
  const recent = i < 4 ? floor : Math.sqrt((values[i - 1] + values[i - 2] + values[i - 3]) / 3)
  const crest = Math.sqrt((values[i] + (values[i + 1] ?? 0)) / 2)

  return Math.max(0, crest - Math.max(1.5 * floor, 1.32 * recent))
}

/** Audible attack candidates on the project timeline, in seconds. No extrapolated beats. */
export function findAccents(
  channels: Float32Array[],
  sampleRate: number,
  kind: Accent['kind'],
  cues: SoundCue[],
): Accent[] {
  if (!channels[0]?.length || !Number.isFinite(sampleRate) || sampleRate <= 0) return []
  const hop = Math.max(1, Math.round(sampleRate / 200))
  const events: Accent[] = []

  for (const cue of cues) {
    if (!cue.ganho) continue
    localPeaks(events, kind, envelope(channels, sampleRate, cue, hop))
  }

  return strongest(events, kind)
}

function localPeaks(events: Accent[], kind: Accent['kind'], levels: ReturnType<typeof envelope>) {
  const { power, edge, start, hop, rate } = levels
  const strengths = new Float32Array(power.length)

  for (let i = 0; i < power.length; i++) {
    // The first difference picks up high-frequency hits over sustained bass.
    strengths[i] = rise(power, i) + 1.6 * rise(edge, i)
  }
  for (let i = 0; i < power.length; i++) {
    const value = strengths[i]

    if (
      !Number.isFinite(value) ||
      value < 0.002 ||
      value <= (strengths[i - 1] ?? 0) ||
      value < (strengths[i + 1] ?? 0)
    )
      continue
    const first = power[i] < 0.08 * (power[i + 1] ?? 0) ? i + 1 : i
    const at = (start + first * hop) / rate

    events.push({ at, kind, strength: value / (value + 0.065) })
  }
}

function strongest(events: Accent[], kind: Accent['kind']) {
  const accepted: Accent[] = []
  const spacing = kind === 'musica' ? 0.18 : 0.09

  for (const event of events.sort((a, b) => b.strength - a.strength)) {
    if (accepted.every((hit) => Math.abs(hit.at - event.at) >= spacing)) accepted.push(event)
    if (accepted.length >= 128) break
  }

  return accepted.sort((a, b) => a.at - b.at)
}
