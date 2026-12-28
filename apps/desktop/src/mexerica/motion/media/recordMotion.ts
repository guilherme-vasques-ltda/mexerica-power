import { trackDesktopCapture } from '../../desktop-updates/restartActivity.ts'

const FPS = 30
const WIDTH = 540
const HEIGHT = 960

type Painter = (canvas: HTMLCanvasElement, time: number) => void

function format(audio: boolean, scale: number): string {
  const types = [
    `video/mp4;codecs=avc1.${scale === 2 ? '420028' : '42E01F'}${audio ? ',mp4a.40.2' : ''}`,
    `video/webm;codecs=vp8${audio ? ',opus' : ''}`,
    'video/mp4',
    'video/webm',
  ]
  const type = types.find((mime) => MediaRecorder.isTypeSupported(mime))

  if (!type) throw new Error('Unsupported motion recording')

  return type
}

function cancellation(signal: AbortSignal) {
  return signal.reason instanceof Error ? signal.reason : new DOMException('Aborted', 'AbortError')
}

function interrupted(): Error {
  return new Error('Incomplete motion recording')
}

// Reject immediately even when the browser is waiting to resume its audio
// context. The caller always closes the context and every track in finally.
function abortable<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  signal.throwIfAborted()

  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(cancellation(signal))

    signal.addEventListener('abort', abort, { once: true })
    void work.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort))
  })
}

async function soundtrack(context: AudioContext, blob: Blob) {
  await context.resume()
  const buffer = await context.decodeAudioData(await blob.arrayBuffer())
  const source = context.createBufferSource()

  source.buffer = buffer

  return source
}

function capture({
  canvas,
  paint,
  seconds,
  recorder,
  audio,
  frame,
  progress,
  signal,
}: {
  canvas: HTMLCanvasElement
  paint: Painter
  seconds: number
  recorder: MediaRecorder
  audio?: AudioBufferSourceNode
  frame: () => void
  progress: (fraction: number) => void
  signal: AbortSignal
}): Promise<Blob> {
  const total = seconds * FPS
  const chunks: Blob[] = []
  let timer: ReturnType<typeof setTimeout>
  let limit: ReturnType<typeof setTimeout>
  let abort: () => void

  return new Promise<Blob>((resolve, reject) => {
    let index = 0

    abort = () => reject(cancellation(signal))
    signal.addEventListener('abort', abort, { once: true })
    recorder.ondataavailable = (event) => {
      if (event.data.size) chunks.push(event.data)
    }
    recorder.onerror = () => reject(interrupted())
    recorder.onstop = () => {
      if (index < total || !chunks.length) return reject(interrupted())

      resolve(new Blob(chunks, { type: recorder.mimeType.split(';')[0] }))
    }
    limit = setTimeout(() => reject(interrupted()), seconds * 1000 + 4000)
    recorder.start()
    audio?.start(0, 0, seconds)
    const start = performance.now()

    function draw() {
      try {
        signal.throwIfAborted()
        const delay = performance.now() - start - (index * 1000) / FPS

        if (delay > 300 || recorder.state !== 'recording') throw interrupted()
        if (index === total) {
          recorder.stop()

          return
        }
        paint(canvas, index / FPS)
        frame()
        progress(index / total)
        index++
        timer = setTimeout(draw, start + (index * 1000) / FPS - performance.now())
      } catch (error) {
        reject(error instanceof Error ? error : interrupted())
      }
    }

    draw()
  }).finally(() => {
    clearTimeout(timer)
    clearTimeout(limit)
    signal.removeEventListener('abort', abort)
    recorder.ondataavailable = null
    recorder.onerror = null
    recorder.onstop = null
  })
}

// The encoder may stop successfully but hand back a broken or audio-only
// container. Require a decodable frame at the intended dimensions before saving.
function verify(blob: Blob, signal: AbortSignal, canvas: HTMLCanvasElement) {
  const video = document.createElement('video')
  const url = URL.createObjectURL(blob)
  let timer: ReturnType<typeof setTimeout>
  let abort: () => void

  return new Promise<void>((resolve, reject) => {
    const fail = () => reject(interrupted())

    timer = setTimeout(fail, 5000)
    video.onerror = fail
    video.onloadeddata = () => {
      if (video.videoWidth === canvas.width && video.videoHeight === canvas.height) resolve()
      else fail()
    }
    abort = () => reject(cancellation(signal))
    signal.addEventListener('abort', abort, { once: true })
    video.muted = true
    video.preload = 'auto'
    video.src = url
  }).finally(() => {
    clearTimeout(timer)
    signal.removeEventListener('abort', abort)
    video.onerror = null
    video.onloadeddata = null
    video.removeAttribute('src')
    video.load()
    URL.revokeObjectURL(url)
  })
}

export async function recordMotion(
  paint: Painter,
  seconds: number,
  sound: Blob | null,
  progress: (fraction: number) => void,
  signal: AbortSignal,
  scale: 1 | 2 = 1,
  landscape = false,
): Promise<Blob> {
  signal.throwIfAborted()
  if (!Number.isInteger(seconds) || seconds < 1 || seconds > 30) {
    throw new RangeError('Invalid motion duration')
  }
  const mimeType = format(Boolean(sound), scale)
  const canvas = document.createElement('canvas')

  canvas.width = (landscape ? HEIGHT : WIDTH) * scale
  canvas.height = (landscape ? WIDTH : HEIGHT) * scale
  const manual =
    typeof CanvasCaptureMediaStreamTrack !== 'undefined' &&
    typeof CanvasCaptureMediaStreamTrack.prototype.requestFrame === 'function'
  const stream = trackDesktopCapture(canvas.captureStream(manual ? 0 : FPS))
  const track = stream.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack
  let context: AudioContext | undefined
  let audio: AudioBufferSourceNode | undefined
  let recorder: MediaRecorder | undefined
  let result: Blob

  try {
    if (sound) {
      context = new AudioContext()
      audio = await abortable(soundtrack(context, sound), signal)
      signal.throwIfAborted()
      const output = context.createMediaStreamDestination()

      audio.connect(output)
      stream.addTrack(output.stream.getAudioTracks()[0])
    }
    recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 5_000_000 * scale })
    result = await capture({
      canvas,
      paint,
      seconds,
      recorder,
      audio,
      frame: () => {
        if (manual) track.requestFrame()
      },
      progress,
      signal,
    })
  } finally {
    if (recorder?.state === 'recording') recorder.stop()
    for (const item of stream.getTracks()) item.stop()
    audio?.disconnect()
    if (context) await context.close()
  }
  signal.throwIfAborted()
  await verify(result, signal, canvas)
  signal.throwIfAborted()
  progress(1)

  return result
}
