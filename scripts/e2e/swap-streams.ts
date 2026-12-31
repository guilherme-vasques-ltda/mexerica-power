// The change streams apps keep open, each reconnecting as the Desktop does when it drops.
import { linger, sleep } from './swap-steps.ts'

export function openStreams(url: string, headers: Record<string, string>) {
  const state = { open: 0, stopped: false, gaps: [] as number[] }

  const follow = async () => {
    let lostAt = 0

    while (!state.stopped) {
      try {
        const response = await fetch(url, { headers })

        if (!response.ok || !response.body) throw new Error(String(response.status))
        if (lostAt) state.gaps.push(Date.now() - lostAt)
        state.open++
        const reader = response.body.getReader()

        try {
          while (!state.stopped && !(await reader.read()).done);
        } finally {
          state.open--
          void reader.cancel().catch(() => {})
        }
      } catch {
        /* reconnects below */
      }
      lostAt = Date.now()
      await sleep(500)
      await linger(1_000)
    }
  }

  return { state, follow }
}
