// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

export const VOICE_MAX_MS = 5 * 60_000

export type VoiceTake = {
  blob: Blob
  durationMs: number
}

export type VoiceRecorder = {
  pause: () => void
  resume: () => void
  isPaused: () => boolean
  elapsedMs: () => number
  /** Normalized live microphone level (0..1) for waveform rendering. */
  level: () => number
  stop: () => Promise<VoiceTake>
  cancel: () => void
}

/** Starts microphone recording in the side panel with pause/resume and live audio level metering. */
export async function startVoiceRecording(opts?: {
  onAutoStop?: (take: VoiceTake) => void
}): Promise<VoiceRecorder> {
  let stream: MediaStream

  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true })
  } catch (error) {
    const name = error instanceof DOMException ? error.name : ''

    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      await chrome.tabs.create({ url: chrome.runtime.getURL('mic.html') })
    }
    throw error
  }

  const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
    ? 'audio/webm;codecs=opus'
    : 'audio/webm'
  const recorder = new MediaRecorder(stream, { mimeType })
  const chunks: BlobPart[] = []

  let audioCtx: AudioContext | null = null
  let analyser: AnalyserNode | null = null
  let sampleBuf: Uint8Array<ArrayBuffer> | null = null

  try {
    audioCtx = new AudioContext()
    const source = audioCtx.createMediaStreamSource(stream)

    analyser = audioCtx.createAnalyser()
    analyser.fftSize = 256
    analyser.smoothingTimeConstant = 0.65
    source.connect(analyser)
    sampleBuf = new Uint8Array(new ArrayBuffer(analyser.fftSize))
  } catch {
    audioCtx = null
    analyser = null
    sampleBuf = null
  }

  let accumulatedMs = 0
  let segmentStartedAt: number | null = Date.now()
  let finished = false
  let stopPromise: Promise<VoiceTake> | null = null

  const currentElapsedMs = () =>
    accumulatedMs + (segmentStartedAt !== null ? Math.max(0, Date.now() - segmentStartedAt) : 0)

  const cleanup = () => {
    clearInterval(capTimer)
    for (const track of stream.getTracks()) track.stop()
    if (audioCtx) {
      void audioCtx.close().catch(() => {})
      audioCtx = null
    }
    analyser = null
    sampleBuf = null
  }

  recorder.addEventListener('dataavailable', (ev) => {
    if (ev.data.size > 0) chunks.push(ev.data)
  })
  recorder.start(250)

  const stopImpl = (): Promise<VoiceTake> => {
    if (stopPromise) return stopPromise
    finished = true
    if (segmentStartedAt !== null) {
      accumulatedMs += Math.max(0, Date.now() - segmentStartedAt)
      segmentStartedAt = null
    }
    const durationMs = accumulatedMs

    stopPromise = new Promise<VoiceTake>((resolve) => {
      const finish = () => {
        cleanup()
        resolve({ blob: new Blob(chunks, { type: mimeType }), durationMs })
      }

      if (recorder.state !== 'inactive') {
        recorder.addEventListener('stop', finish, { once: true })
        recorder.stop()
      } else {
        finish()
      }
    })

    return stopPromise
  }

  const capTimer = setInterval(() => {
    if (!finished && currentElapsedMs() >= VOICE_MAX_MS) {
      void stopImpl().then((take) => opts?.onAutoStop?.(take))
    }
  }, 500)

  return {
    pause: () => {
      if (finished || recorder.state !== 'recording') return
      if (segmentStartedAt !== null) {
        accumulatedMs += Math.max(0, Date.now() - segmentStartedAt)
        segmentStartedAt = null
      }
      recorder.pause()
    },
    resume: () => {
      if (finished || recorder.state !== 'paused') return
      segmentStartedAt = Date.now()
      recorder.resume()
    },
    isPaused: () => recorder.state === 'paused',
    elapsedMs: currentElapsedMs,
    level: () => {
      if (finished || recorder.state !== 'recording' || !analyser || !sampleBuf) return 0
      analyser.getByteTimeDomainData(sampleBuf)
      let sumSq = 0

      for (let i = 0; i < sampleBuf.length; i++) {
        const centered = (sampleBuf[i]! - 128) / 128

        sumSq += centered * centered
      }
      const rms = Math.sqrt(sumSq / sampleBuf.length)

      return Math.min(1, rms * 3.4)
    },
    stop: stopImpl,
    cancel: () => {
      if (finished) return
      finished = true
      segmentStartedAt = null
      if (recorder.state !== 'inactive') recorder.stop()
      cleanup()
    },
  }
}
