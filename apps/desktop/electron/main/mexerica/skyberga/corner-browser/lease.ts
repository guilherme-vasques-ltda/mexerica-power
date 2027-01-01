type Mode = 'working' | 'paused' | 'manual' | 'stopped'

export function createCornerLease(owner: AbortSignal) {
  let mode: Mode = owner.aborted ? 'stopped' : 'working'
  let generation = new AbortController()

  function change(next: Mode) {
    if (mode === 'stopped' || next === mode) return
    const before = generation

    mode = next
    generation = new AbortController()
    before.abort()
    if (next === 'stopped') {
      generation.abort()
      owner.removeEventListener('abort', stop)
    }
  }

  function stop() {
    change('stopped')
  }

  if (!owner.aborted) owner.addEventListener('abort', stop, { once: true })

  return {
    mode: () => mode,
    grant() {
      if (mode !== 'working' || owner.aborted) return null
      const signal = generation.signal

      return { signal, current: () => !owner.aborted && !signal.aborted && mode === 'working' }
    },
    pause: () => change('paused'),
    take: () => change('manual'),
    changePage() {
      if (mode === 'stopped') return
      const before = generation

      generation = new AbortController()
      before.abort()
    },
    async resume(probe: () => Promise<boolean>) {
      if (mode !== 'paused' && mode !== 'manual') return false
      const before = generation

      try {
        if (!(await probe()) || before !== generation || owner.aborted) return false
        change('working')

        return true
      } catch {
        return false
      }
    },
    stop,
  }
}
