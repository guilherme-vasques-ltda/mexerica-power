import { useLayoutEffect } from 'react'

const captures = new Set<MediaStream>()
let holds = 0

export function keepDesktopOpen() {
  let held = true

  holds += 1

  return () => {
    if (held) holds -= 1
    held = false
  }
}

export function useKeepsDesktopOpen(active: boolean) {
  useLayoutEffect(() => (active ? keepDesktopOpen() : undefined), [active])
}

export function trackDesktopCapture(stream: MediaStream) {
  captures.add(stream)

  return stream
}

export function rendererHasRestartActivity() {
  for (const stream of captures) {
    if (stream.getTracks().every((track) => track.readyState === 'ended')) captures.delete(stream)
  }

  return holds > 0 || captures.size > 0
}
