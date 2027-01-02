// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
export const RESTART_WINDOW = 60_000
export const RESTART_LIMIT = 3

export type Circuit = { attempts: number[]; open: boolean }
export const closedCircuit = (): Circuit => ({ attempts: [], open: false })

export function restartPolicy(
  state: Circuit,
  now: number,
  startedAt: number,
  keepRunning: boolean,
) {
  const attempts =
    now - startedAt >= RESTART_WINDOW
      ? []
      : state.attempts.filter((attempt) => now - attempt < RESTART_WINDOW)

  if (!keepRunning || state.open) return { circuit: { attempts, open: state.open }, delay: null }
  if (attempts.length >= RESTART_LIMIT) return { circuit: { attempts, open: true }, delay: null }

  return { circuit: { attempts, open: false }, delay: 1000 * 2 ** attempts.length }
}
