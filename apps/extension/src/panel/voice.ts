// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

export type VoiceRecorder = {
  stop: () => Promise<Blob>
  cancel: () => void
}

/** Starts microphone recording in the side panel, opening mic.html if permission is needed. */
export async function startVoiceRecording(): Promise<VoiceRecorder> {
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

  recorder.addEventListener('dataavailable', (ev) => {
    if (ev.data.size > 0) chunks.push(ev.data)
  })
  recorder.start()

  const cleanup = () => {
    for (const track of stream.getTracks()) track.stop()
  }

  return {
    stop: () =>
      new Promise<Blob>((resolve) => {
        recorder.addEventListener(
          'stop',
          () => {
            cleanup()
            resolve(new Blob(chunks, { type: mimeType }))
          },
          { once: true },
        )
        if (recorder.state !== 'inactive') recorder.stop()
        else {
          cleanup()
          resolve(new Blob(chunks, { type: mimeType }))
        }
      }),
    cancel: () => {
      if (recorder.state !== 'inactive') recorder.stop()
      cleanup()
    },
  }
}
