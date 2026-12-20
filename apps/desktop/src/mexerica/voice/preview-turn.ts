import { onReadingChange, readingId, stopReading } from './read-aloud.ts'

export const VOICE_SAMPLE_ID = 'mexerica-voice-preview'
let activePreview: (() => void) | undefined

export function stopVoiceSample() {
  if (readingId() === VOICE_SAMPLE_ID) stopReading()
}

/**
 * A live-call preview and reading aloud never talk at once. Starting the preview stops any reading,
 * in every window, with the audio it is still waiting for; any reading that starts stops the preview.
 */
export function exclusivePreview(stopPreview: () => void) {
  const offHere = onReadingChange(() => {
    if (readingId() !== null) stopPreview()
  })
  const offElsewhere = window.api.onMexericaStopReading(stopPreview)

  return {
    start() {
      if (activePreview !== stopPreview) activePreview?.()
      activePreview = stopPreview
      stopReading()
      void window.api.mexericaReadingStarted().catch(() => {})
    },
    close() {
      if (activePreview === stopPreview) activePreview = undefined
      offHere()
      offElsewhere()
    },
  }
}
