import { useEffect, useState } from 'react'

import { useLocalRuntimeState } from '../../hooks/useLocalRuntimeState'

import type { TerminalKeyState } from '../../../shared/mexerica/terminal-key'

/** What this computer's terminal has and the person's answer; read again as its agents change. */
export function useTerminalKey() {
  const runtime = useLocalRuntimeState()
  const [state, setState] = useState<TerminalKeyState | null>(null)

  useEffect(() => {
    let current = true

    window.api.mexericaTerminalKeyGet().then(
      (next) => {
        if (current) setState(next)
      },
      () => {},
    )

    return () => {
      current = false
    }
  }, [runtime])

  return {
    state,
    choose: async (allow: boolean) => setState(await window.api.mexericaTerminalKeySet(allow)),
  }
}
