import type { SessionConfigState, SessionConfigSelection } from '../../api/session-config-types.ts'

export function stillOffered(selections: SessionConfigSelection[], data?: SessionConfigState) {
  return selections.filter((selection) =>
    data?.options.some(
      (option) =>
        option.id === selection.configId &&
        option.options.some((choice) => choice.value === selection.value),
    ),
  )
}

/** `data` with each effort level picked here, by option id, as current where the runtime offers it. */
export function withEffortPicks(
  data: SessionConfigState,
  picks: Partial<Record<string, string>>,
): SessionConfigState {
  return {
    ...data,
    options: data.options.map((option) => {
      const picked = picks[option.id]

      return picked !== undefined &&
        option.kind === 'effort' &&
        option.options.some((choice) => choice.value === picked)
        ? { ...option, currentValue: picked }
        : option
    }),
  }
}

export type ConfigSnapshot = {
  queued?: SessionConfigSelection[]
  data?: SessionConfigState
  loading: boolean
  slow: boolean
  saving: boolean
  error?: string
  /** Why the last change was refused: held until the next pick or a dismissal. */
  writeError?: string
}

export type Transport = {
  read: () => Promise<SessionConfigState>
  write: (selection: SessionConfigSelection) => Promise<SessionConfigState>
}
export const INITIAL: ConfigSnapshot = { loading: true, slow: false, saving: false }
