import { targetFormat } from './formats.ts'
import { muxMP4 } from './mp4.ts'
import { recordMotion } from './recordMotion.ts'
import { muxWebM } from './webm.ts'

import type { Production } from '../production'
import type { Cut } from './cut'
import type { Packet } from './packets.ts'

function bytes(data: AllowSharedBufferSource) {
  return ArrayBuffer.isView(data)
    ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice()
    : new Uint8Array(data).slice()
}

function packet(chunk: EncodedAudioChunk | EncodedVideoChunk): Packet {
  const data = new Uint8Array(chunk.byteLength)

  chunk.copyTo(data)

  return { time: chunk.timestamp, key: chunk.type === 'key', data }
}

async function soundtrack(wav: Blob | null, signal: AbortSignal, options: AudioEncoderConfig) {
  let description: Uint8Array | undefined
  const chunks: Packet[] = []

  if (!wav) return { chunks, description }
  // mixAudio produces a canonical stereo PCM16 WAV with a 44-byte header.
  const pcm = new Int16Array(await wav.arrayBuffer(), 44)
  let failed: DOMException | undefined
  const encoder = new AudioEncoder({
    output: (c, meta) => {
      if (meta?.decoderConfig?.description) description = bytes(meta.decoderConfig.description)
      chunks.push(packet(c))
    },
    error: (err) => {
      failed = err
    },
  })

  try {
    encoder.configure(options)
    const size = options.codec === 'opus' ? 960 : 1024

    for (let frame = 0; frame < pcm.length / 2; frame += size) {
      signal.throwIfAborted()
      const block = new AudioData({
        format: 's16',
        sampleRate: 48000,
        numberOfChannels: 2,
        numberOfFrames: Math.min(size, pcm.length / 2 - frame),
        timestamp: Math.round((frame * 1e6) / 48000),
        data: pcm.subarray(2 * frame, 2 * (frame + size)),
      })

      try {
        encoder.encode(block)
      } finally {
        block.close()
      }
    }
    await encoder.flush()
    if (failed) throw failed
    if (!chunks.length) throw new Error('Empty soundtrack')

    return { chunks, description }
  } finally {
    if (encoder.state !== 'closed') encoder.close()
  }
}

async function verify(blob: Blob, width: number, height: number, seconds: number) {
  const url = URL.createObjectURL(blob)
  const el = document.createElement('video')

  try {
    await new Promise<void>((resolve, reject) => {
      const fail = () => reject(new Error('Incomplete video'))
      const timeout = setTimeout(fail, 5000)

      el.onloadeddata = () => {
        clearTimeout(timeout)
        if (
          el.videoWidth !== width ||
          el.videoHeight !== height ||
          !Number.isFinite(el.duration) ||
          Math.abs(el.duration - seconds) >= 0.05
        )
          fail()
        else resolve()
      }
      el.onerror = () => {
        clearTimeout(timeout)
        fail()
      }
      el.muted = true
      el.src = url
    })
  } finally {
    el.removeAttribute('src')
    el.load()
    URL.revokeObjectURL(url)
  }
}

function pushFrame(enc: VideoEncoder, canvas: HTMLCanvasElement, i: number) {
  const time = Math.round((i * 1e6) / 30)
  const f = new VideoFrame(canvas, {
    timestamp: time,
    duration: Math.round(((i + 1) * 1e6) / 30) - time,
  })

  try {
    enc.encode(f, { keyFrame: i % 30 === 0 })
  } finally {
    f.close()
  }
}

export async function encodeCut(
  cut: Cut,
  plan: Production,
  kind: 1 | 2 | 'webm',
  progress: (n: number) => void,
  signal: AbortSignal,
) {
  signal.throwIfAborted()
  const landscape = plan.formato === '16:9'
  const target = await targetFormat(kind, landscape, Boolean(cut.mix))

  signal.throwIfAborted()
  if (!target)
    return recordMotion(
      (el, time) => cut.paint(el, time, true, plan),
      plan.segundos,
      cut.mix,
      progress,
      signal,
      kind === 'webm' ? 2 : kind,
      landscape,
    )
  cut.pause()
  const { width, height } = target.video
  const audio = await soundtrack(cut.mix, signal, target.audio)
  let avc: Uint8Array | undefined
  let space: VideoColorSpaceInit | undefined
  const canvas = document.createElement('canvas')

  canvas.width = width
  canvas.height = height
  const video: Packet[] = []
  const count = plan.segundos * 30
  let failed: DOMException | undefined
  const enc = new VideoEncoder({
    error: (e) => {
      failed = e
    },
    output: (chunk, meta) => {
      const config = meta?.decoderConfig

      if (config?.description) avc = bytes(config.description)
      if (config?.colorSpace) space = config.colorSpace
      video.push(packet(chunk))
    },
  })
  const cancel = () => {
    if (enc.state !== 'closed') enc.close()
  }

  signal.addEventListener('abort', cancel, { once: true })
  try {
    enc.configure(target.video)
    for (let i = 0; i < count; i++) {
      signal.throwIfAborted()
      if (failed) throw failed
      await cut.drawFrame(canvas, i / 30, plan, signal)
      pushFrame(enc, canvas, i)
      if (enc.encodeQueueSize >= 8) await enc.flush()
      if (i % 5 === 0) progress(i / count)
    }
    await enc.flush()
    if (failed) throw failed
    if (video.length !== count) throw new Error('Missing frames')
    const result =
      target.format === 'MP4'
        ? muxMP4(
            {
              width,
              height,
              seconds: plan.segundos,
              avc: avc ?? new Uint8Array(),
              aac: audio.description,
              space,
            },
            video,
            audio.chunks,
          )
        : muxWebM(width, height, plan.segundos, video, audio.chunks, audio.description, {
            codec: target.video.codec,
            space,
          })

    await verify(result, width, height, plan.segundos)
    signal.throwIfAborted()
    progress(1)

    return result
  } finally {
    signal.removeEventListener('abort', cancel)
    cancel()
  }
}
