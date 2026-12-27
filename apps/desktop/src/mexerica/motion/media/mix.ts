import { pcmWav } from '../../voice/muse-wav.ts'

import { MediaProblem } from './problem.ts'

/** Times are seconds. For reversed playback, corte is measured from the end of the file. */
export type SoundCue = {
  id: string
  inicio: number
  corte: number
  duracao: number
  ganho: number
  ataque?: number
  cauda?: number
  pan?: number
  reverso?: boolean
}

const RATE = 48_000
const MIB = 1024 * 1024
const BLOCK = RATE / 100
const frame = (seconds: number) => Math.round(seconds * RATE)
const inRange = (n: number, min: number, max: number) => Number.isFinite(n) && n >= min && n <= max

const validFade = (n?: number) => n === undefined || inRange(n, 0, 30)

function checkCue(cue: SoundCue, seconds: number) {
  const { id, inicio, corte, duracao, ganho, ataque, cauda, pan = 0, reverso = false } = cue

  if (
    typeof id !== 'string' ||
    !id.trim() ||
    !inRange(inicio, 0, seconds) ||
    !inRange(corte, 0, 120) ||
    !inRange(duracao, 1 / RATE, seconds) ||
    frame(inicio + duracao) > frame(seconds) ||
    !inRange(ganho, 0, 8) ||
    !validFade(ataque) ||
    !validFade(cauda) ||
    !inRange(pan, -1, 1) ||
    typeof reverso !== 'boolean'
  )
    throw new RangeError('Invalid sound cue')
}

function collect(seconds: number, cues: SoundCue[], files: ReadonlyMap<string, Blob>) {
  if (!inRange(seconds, 1 / RATE, 30) || !cues.length || cues.length > 256) {
    throw new RangeError('Invalid motion soundtrack')
  }
  const groups = new Map<string, { file: Blob; cuts: SoundCue[] }>()
  let total = 0
  let bytes = 0

  for (const cue of cues) {
    checkCue(cue, seconds)
    total += cue.duracao
    const group = groups.get(cue.id)

    if (group) {
      group.cuts.push(cue)
      continue
    }
    const file = files.get(cue.id)

    if (!file?.size || file.size > 20 * MIB) throw new RangeError('Missing or oversized sound file')
    groups.set(cue.id, { file, cuts: [cue] })
    bytes += file.size
  }
  if (total > 240 || groups.size > 32 || bytes > 64 * MIB) {
    throw new RangeError('Soundtrack exceeds the mix limits')
  }

  return groups
}

function add(output: Float32Array, source: AudioBuffer, cue: SoundCue, allowShort: boolean) {
  const start = frame(cue.inicio)
  const offset = frame(cue.corte)
  const frames = frame(cue.inicio + cue.duracao) - start
  const count = Math.min(frames, source.length - offset)

  // Decoders can trim different amounts of padding on compressed sources.
  if (count < 1 || (!allowShort && frames - count > frame(0.05)))
    throw new MediaProblem(cue.id, 'short')

  const left = source.getChannelData(0)
  const right = source.numberOfChannels === 1 ? left : source.getChannelData(1)
  const level = source.numberOfChannels === 1 ? cue.ganho * Math.SQRT1_2 : cue.ganho
  const leftGain = level * Math.sqrt(1 - (cue.pan ?? 0))
  const rightGain = level * Math.sqrt(1 + (cue.pan ?? 0))
  const attack = frame(cue.ataque ?? 0.005)
  const release = frame(cue.cauda ?? 0.02)

  for (let i = 0; i < count; i++) {
    const from = cue.reverso ? source.length - 1 - offset - i : offset + i
    const to = (start + i) * 2
    const fade = Math.min(1, attack ? i / attack : 1, release ? (count - 1 - i) / release : 1)

    output[to] += left[from] * leftGain * fade
    output[to + 1] += right[from] * rightGain * fade
  }

  return frames - count > frame(0.05) ? (start + count) / RATE : undefined
}

// Measure the actual voice in 10 ms blocks. Smooth over 100 ms on each side so
// the bed recedes before words and comes back gently during longer pauses.
function attenuation(voice: Float32Array, wave?: Float32Array) {
  const size = BLOCK * 2
  const count = Math.ceil(voice.length / size)
  const energy = new Float32Array(count)
  const gains = new Float32Array(count + 1)

  for (let i = 0; i < count; i++) {
    const end = Math.min(voice.length, (i + 1) * size)
    let sum = 0

    for (let j = i * size; j < end; j++) sum += voice[j] ** 2
    energy[i] = Math.min(1, Math.sqrt(sum / (end - i * size)) / 0.06)
  }
  for (let i = 0; i < count; i++) {
    let sum = 0
    const start = Math.max(0, i - 10)
    const end = Math.min(count, i + 11)

    for (let j = start; j < end; j++) sum += energy[j]
    gains[i] = 1 - (0.59 * sum) / (end - start)
  }
  gains[count] = gains[count - 1]

  wave?.set(energy)

  return gains
}

function master(voice: Float32Array, bed: Float32Array, wave?: Float32Array) {
  const gains = attenuation(voice, wave)
  // A loud hit must not change unrelated scenes. Limit the stereo pair together,
  // with one 10 ms block to ramp down before a peak and back up afterwards.
  const ceiling = new Float64Array(gains.length).fill(1)

  for (let i = 0; i < bed.length; i += 2) {
    const t = i / (2 * BLOCK)
    const j = Math.floor(t)
    const level = gains[j] + (gains[j + 1] - gains[j]) * (t - j)

    bed[i] = voice[i] + bed[i] * level
    bed[i + 1] = voice[i + 1] + bed[i + 1] * level
    const peak = Math.max(Math.abs(bed[i]), Math.abs(bed[i + 1]))

    if (!Number.isFinite(peak)) throw new RangeError('Invalid audio samples')
    if (peak > 0.81) {
      ceiling[j] = Math.min(ceiling[j], 0.81 / peak)
      ceiling[j + 1] = Math.min(ceiling[j + 1], 0.81 / peak)
    }
  }
  for (let j = 0; j + 1 < ceiling.length; j++) {
    if (ceiling[j] === 1 && ceiling[j + 1] === 1) continue
    const start = j * BLOCK * 2
    const end = Math.min(start + BLOCK * 2, bed.length)
    const slope = (ceiling[j + 1] - ceiling[j]) / (BLOCK * 2)

    for (let i = start; i < end; i += 2) {
      const scale = ceiling[j] + (i - start) * slope

      bed[i] *= scale
      bed[i + 1] *= scale
    }
  }

  // pcmWav encodes the interleaved values unchanged. Set its three mono header
  // fields to stereo, 16 bits per channel, four bytes per frame.
  const bytes = pcmWav(bed, RATE)
  const view = new DataView(bytes.buffer)

  view.setUint16(22, 2, true)
  view.setUint32(28, RATE * 4, true)
  view.setUint16(32, 4, true)

  return new Blob([bytes], { type: 'audio/wav' })
}

export async function mixAudio(
  seconds: number,
  cues: SoundCue[],
  files: ReadonlyMap<string, Blob>,
  voiceIds: ReadonlySet<string>,
  options: boolean | { onShortVoice: (id: string, end: number) => void } = false,
  onTrack?: (id: string, source: AudioBuffer, cuts: SoundCue[]) => void,
  wave?: Float32Array,
): Promise<Blob> {
  const allowShort = options === true
  const groups = collect(seconds, cues, files)
  const decoder = new OfflineAudioContext(2, 1, RATE)
  const voice = new Float32Array(frame(seconds) * 2)
  const bed = new Float32Array(voice.length)

  // Web Audio resamples each source to the target rate. Decode it only once,
  // process all its cuts and release it before decoding the next source.
  for (const [id, { file, cuts }] of groups) {
    let source: AudioBuffer

    try {
      source = await decoder.decodeAudioData(await file.arrayBuffer())
    } catch (cause) {
      throw new MediaProblem(id, 'decode', cause)
    }
    if (source.numberOfChannels > 2 || source.length > frame(120))
      throw new MediaProblem(id, 'decode')
    onTrack?.(id, source, cuts)
    const speech = voiceIds.has(id)

    for (const cue of cuts) {
      const end = add(speech ? voice : bed, source, cue, allowShort || speech)

      if (speech && end !== undefined && typeof options === 'object') options.onShortVoice(id, end)
    }
  }

  return master(voice, bed, wave)
}
