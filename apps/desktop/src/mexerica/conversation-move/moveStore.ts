// Mexerica (MEP-2769): where each conversation's move stands, kept outside React so a move that
// waits goes on while the person reads another conversation.
import type {
  ConversationMoveFilesSummary,
  ProjectChangeFile,
  ProjectChangesPackage,
  ProjectChangesPreview,
} from '../../api/agent-types'
import type { AgentDevice } from '../../api/device-types'
import type { AgentProvider, RuntimeInstance } from '../../types/runtime'
import type { DestinationServices } from './services.ts'

export type MoveResult = {
  runtimeId: string
  runtimeLabel: string
  agentRuntime: AgentProvider
  files?: ConversationMoveFilesSummary
  projectPackage?: ProjectChangesPackage
}

export type MoveRequest = {
  teamId: string
  sessionId: string
  /** `composer` says everything above the message box; `details` keeps its dialog and toasts. */
  surface: 'composer' | 'details'
  bot: boolean
  from: { runtimeId?: string; name: string }
  to: { runtimeId: string; name: string }
  /** The destination's agent, as picked. */
  target: {
    instance: RuntimeInstance
    access?: AgentDevice['access']
    viewerId?: string
  }
  /** A response is in progress, so a move that cannot wait would stop it. */
  busy: boolean
  /** Shows the move on the conversation while the server takes it. */
  setMoving: (moving: boolean) => void
  /** Brings the conversation up to date once it has moved. */
  moved: (result: MoveResult) => Promise<void>
}

export type MovePlan = {
  /** The server takes `whenIdle` and `undo`; an older one rejects both. */
  waits: boolean
  grant: boolean
  carryFiles: boolean
  projectChanges: ProjectChangeFile[]
  undo?: boolean
}

export type MoveState = { request: MoveRequest } & (
  | { step: 'checking' }
  | {
      step: 'asking'
      plan: MovePlan
      lines: string[]
      /** The destination is a teammate's computer, whose sharing has a page to read. */
      docs: boolean
      withoutFiles: boolean
      projectChanges?: ProjectChangesPreview
      services?: DestinationServices
      access: { computerDeviceId: string | null; losingIds: string[] } | null
      changed?: boolean
      error?: string
      confirming?: boolean
    }
  | { step: 'waiting'; plan: MovePlan }
  | { step: 'moving'; plan: MovePlan }
  | { step: 'moved'; canUndo: boolean; projectPackage?: MoveResult['projectPackage'] }
  | { step: 'failed'; reason: string; again?: MovePlan | 'check' }
)

export const moveKey = (teamId: string | undefined, sessionId: string | undefined) =>
  `${teamId ?? ''}:${sessionId ?? ''}`

const states = new Map<string, MoveState>()
const listeners = new Set<() => void>()

export const readMove = (key: string) => states.get(key)

export function writeMove(key: string, state: MoveState | undefined) {
  if (state) states.set(key, state)
  else states.delete(key)
  for (const listener of listeners) listener()
}

export function subscribeMoves(listener: () => void) {
  listeners.add(listener)

  return () => {
    listeners.delete(listener)
  }
}

export function forgetMoves() {
  for (const key of states.keys()) writeMove(key, undefined)
}

export const inState = <S extends MoveState['step']>(key: string, step: S) => {
  const state = readMove(key)

  return state?.step === step ? (state as Extract<MoveState, { step: S }>) : undefined
}

export function selectProjectChange(key: string, file: ProjectChangeFile, selected: boolean) {
  const state = inState(key, 'asking')

  if (!state || state.confirming) return
  const projectChanges = selected
    ? [...state.plan.projectChanges.filter((entry) => entry.path !== file.path), file]
    : state.plan.projectChanges.filter((entry) => entry.path !== file.path)

  writeMove(key, { ...state, plan: { ...state.plan, projectChanges } })
}
