// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
type SpeechEvent = { speechId: string; part: number; event: 'start' | 'end' | 'cancelled' }
export type Speech = {
  say(parts: readonly string[], locale: string): string | null
  off?(): boolean
  stop(): void
  onEvent(listener: (event: SpeechEvent) => void): () => void
}

export function narrateInk({
  speech,
  locale,
  parts,
  signal,
  paint,
  cancel,
}: {
  speech?: Speech
  locale: string
  parts: readonly string[]
  signal: AbortSignal
  paint: (part?: number) => Promise<boolean>
  cancel: () => void
}): Promise<boolean> {
  if (signal.aborted) return Promise.resolve(false)
  if (!speech) return paint()

  return new Promise((first) => {
    let speechId: string | null = null
    let next = 0
    let stopped = false
    let voiceEnded = false
    let painting = Promise.resolve()
    const finish = () => {
      off()
      signal.removeEventListener('abort', lost)
    }
    const lost = () => {
      stopped = true
      finish()
      if (speechId && !voiceEnded) speech.stop()
      cancel()
      first(false)
    }
    const off = speech.onEvent((event) => {
      if (stopped || !speechId || event.speechId !== speechId) return
      if (event.event === 'cancelled') {
        stopped = true
        finish()
        cancel()
        first(false)

        return
      }
      if (event.event === 'end' && event.part === parts.length - 1) {
        voiceEnded = true
        if (next !== parts.length) return lost()
        void painting.then(finish, finish)
      }
      if (event.event !== 'start' || event.part !== next || next >= parts.length) return
      const part = next++

      painting = painting.then(async () => {
        if (stopped || signal.aborted) return first(false)
        const drawn = await paint(part).catch(() => false)

        if (!drawn) lost()
        if (part === 0) first(drawn)
      })
    })

    signal.addEventListener('abort', lost, { once: true })
    speechId = speech.say(parts, locale)
    if (speechId) return
    finish()
    first(paint())
  })
}
