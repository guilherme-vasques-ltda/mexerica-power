/** The few calls a preview needs from an audio element. */
export type PreviewAudio = {
  play: () => Promise<void>
  pause: () => void
  onended: ((event: Event) => unknown) | null
  onerror: ((event: Event) => unknown) | null
}

export type PreviewMedia = {
  url: (blob: Blob) => string
  revoke: (url: string) => void
  audio: (url: string) => PreviewAudio
}

const browserMedia: PreviewMedia = {
  url: (blob) => URL.createObjectURL(blob),
  revoke: (url) => URL.revokeObjectURL(url),
  audio: (url) => new Audio(url),
}

/**
 * Plays one voice preview at a time from memory. Each preview's blob URL is let go once: when it
 * ends or fails, when the next one replaces it, when `play()` is refused, and on `close()`.
 */
export function previewPlayer(media: PreviewMedia = browserMedia) {
  let current:
    { audio: PreviewAudio; url: string; done: boolean; finished?: () => void } | undefined
  let closed = false
  const release = (entry: typeof current, notify = true) => {
    if (!entry || entry.done) return
    entry.done = true
    entry.audio.onended = null
    entry.audio.onerror = null
    entry.audio.pause()
    media.revoke(entry.url)
    if (current === entry) current = undefined
    if (notify) entry.finished?.()
  }

  return {
    async play(audio: Uint8Array<ArrayBuffer>, type: string, finished?: () => void) {
      if (closed) return
      release(current)
      const url = media.url(new Blob([audio], { type }))
      const entry = { audio: media.audio(url), url, done: false, finished }

      current = entry
      entry.audio.onended = () => release(entry)
      entry.audio.onerror = () => release(entry)
      try {
        await entry.audio.play()
      } catch (error) {
        release(entry, false)
        throw error
      }
    },
    /** Stops the preview playing now; a later one still plays. */
    stop() {
      release(current)
    },
    /** Stops and lets go of the preview; a preview that arrives later is not played. */
    close() {
      closed = true
      release(current)
    },
  }
}
