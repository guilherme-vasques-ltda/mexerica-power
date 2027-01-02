// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { VOICE_CLOSE_MS, VOICE_LEASE_MS } from '../../../main/skyberga/live/voice-media-wire.ts'
import type {
  VoiceMediaControl,
  VoiceMediaEvent,
} from '../../../main/skyberga/live/voice-media-wire.ts'

export function startVoiceMedia(
  send: (event: VoiceMediaEvent) => void,
  deps = {
    connection: () => new RTCPeerConnection({ iceServers: [] }),
    microphone: () =>
      navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: false,
      }),
    speaker: () => document.createElement('audio'),
    audioContext: () => new AudioContext(),
    stream: (track: MediaStreamTrack) => new MediaStream([track]),
    now: () => performance.now(),
  },
) {
  const peer = deps.connection()
  const speaker = deps.speaker()
  const events = peer.createDataChannel('oai-events')
  let mic: MediaStream | undefined
  let remote: MediaStreamTrack | undefined
  let context: AudioContext | undefined
  let level: AnalyserNode | undefined
  let samples: Float32Array<ArrayBuffer> | undefined
  let lease: ReturnType<typeof setTimeout> | undefined
  let finishing: ReturnType<typeof setTimeout> | undefined
  let meter: ReturnType<typeof setInterval> | undefined
  let offered = false
  let answered = false
  let started = false
  let ready = false
  let active = false
  let speaking = false
  let closing = false
  let done = false
  let hushUntil = 0
  const caption: Record<'user' | 'model', string> = { user: '', model: '' }

  function silence() {
    active = false
    clearTimeout(lease)
    clearInterval(meter)
    for (const track of mic?.getTracks() ?? []) track.stop()
    speaker.muted = true
    speaker.pause()
    speaker.srcObject = null
    samples?.fill(0)
    if (context) void context.close().catch(() => undefined)
  }

  function finish(type: 'closed' | 'finished' | 'failed' | 'mic_denied') {
    if (done) return
    done = true
    silence()
    clearTimeout(finishing)
    events.close()
    peer.close()
    send({ type })
  }

  function close() {
    if (done || closing) return
    closing = true
    silence()
    if (events.readyState !== 'open' || !started) return finish('finished')
    finishing = setTimeout(() => finish('finished'), VOICE_CLOSE_MS)
    try {
      events.send(JSON.stringify({ type: 'session.close' }))
    } catch {
      finish('finished')
    }
  }

  function onReady() {
    if (done || closing || ready || !started || !remote || peer.connectionState !== 'connected')
      return
    ready = true
    send({ type: 'ready' })
  }

  function onMediaLevel() {
    if (!active || !level || !samples) return
    const muted = deps.now() < hushUntil

    speaker.muted = muted
    level.getFloatTimeDomainData(samples)
    const energy = samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length
    const audible = !muted && energy > 0.00001

    if (speaking === audible) return
    speaking = audible
    send({ type: 'speaking', value: speaking })
  }

  function activate(remainingMs: number) {
    if (!ready || !remote || !mic || active) return finish('failed')
    active = true
    resetLease(remainingMs)
    context = deps.audioContext()
    level = context.createAnalyser()
    samples = new Float32Array(level.fftSize)
    const stream = deps.stream(remote)

    context.createMediaStreamSource(stream).connect(level)
    speaker.srcObject = stream
    speaker.muted = false
    void speaker.play().catch(() => {
      if (!closing) finish('failed')
    })
    for (const track of mic.getAudioTracks()) track.enabled = true
    meter = setInterval(onMediaLevel, 75)
  }

  function resetLease(ms: number) {
    clearTimeout(lease)
    lease = setTimeout(close, ms)
  }

  function receive(event: MessageEvent) {
    if (done || typeof event.data !== 'string' || event.data.length > 65_536) return
    try {
      const value = JSON.parse(event.data) as Record<string, unknown> | null

      if (!value) return
      if (value.type === 'session.closed') return finish('closed')
      if (closing) return
      if (value.type === 'error') return finish('failed')
      if (value.type === 'session.started') {
        started = true
        onReady()
      }
      const speaker =
        value.type === 'session.input_transcript.delta'
          ? 'user'
          : value.type === 'session.output_transcript.delta'
            ? 'model'
            : null

      if (!active || !speaker || typeof value.delta !== 'string') return
      const other = speaker === 'user' ? 'model' : 'user'

      caption[other] = ''
      caption[speaker] = (caption[speaker] + value.delta).slice(-1000)
      send({ type: 'caption', speaker, text: caption[speaker] })
    } catch {
      finish('failed')
    }
  }

  events.addEventListener('message', receive)
  events.addEventListener('close', () => finish(closing ? 'finished' : 'failed'))
  events.addEventListener('error', () => finish(closing ? 'finished' : 'failed'))
  peer.addEventListener('connectionstatechange', () => {
    if (['failed', 'closed', 'disconnected'].includes(peer.connectionState))
      finish(closing ? 'finished' : 'failed')
    else onReady()
  })
  peer.addEventListener('track', (event) => {
    if (event.track.kind !== 'audio' || remote) return finish('failed')
    remote = event.track
    remote.addEventListener('ended', () => finish(closing ? 'finished' : 'failed'), { once: true })
    onReady()
  })
  const offer = () => {
    if (done || closing || offered || peer.iceGatheringState !== 'complete') return
    const sdp = peer.localDescription?.sdp

    if (sdp === undefined) return
    offered = true
    send({ type: 'offer', sdp })
  }

  peer.addEventListener('icegatheringstatechange', offer)
  void (async () => {
    try {
      try {
        mic = await deps.microphone()
      } catch (error) {
        return finish(
          error instanceof DOMException && error.name === 'NotAllowedError'
            ? 'mic_denied'
            : 'failed',
        )
      }
      const [track] = mic.getAudioTracks()

      if (done || closing) return silence()
      if (!track || mic.getTracks().length !== 1) return finish('failed')
      track.enabled = false
      track.addEventListener('ended', () => finish('failed'), { once: true })
      peer.addTrack(track, mic)
      await peer.setLocalDescription(await peer.createOffer())
      offer()
    } catch {
      finish('failed')
    }
  })()

  return (message: VoiceMediaControl) => {
    if (!message || done || closing) return
    try {
      switch (message.type) {
        case 'close':
          return close()
        case 'answer':
          if (!offered || answered || typeof message.sdp !== 'string') return finish('failed')
          answered = true
          void peer
            .setRemoteDescription({ type: 'answer', sdp: message.sdp })
            .catch(() => finish('failed'))

          return
        case 'interrupt':
          hushUntil = deps.now() + 1500
          speaker.muted = true

          return
        case 'activate':
        case 'renew':
          if (!(message.remainingMs > 0 && message.remainingMs <= VOICE_LEASE_MS))
            return finish('failed')
          if (message.type === 'activate') activate(message.remainingMs)
          else if (active) resetLease(message.remainingMs)
      }
    } catch {
      finish('failed')
    }
  }
}
