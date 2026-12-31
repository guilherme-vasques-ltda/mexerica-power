import type { BotAccessChoice } from '../../../shared/mexerica/bot-access'
import type {
  TodoistAccount,
  TodoistDraftAccess,
  TodoistEffect,
  TodoistLink,
  TodoistPreview,
  TodoistProject,
  TodoistProjectChoice,
  TodoistPurpose,
  TodoistResolve,
  TodoistReturn,
  TodoistState,
  TodoistSyncChoice,
} from '../../../shared/mexerica/todoist'

/** The Todoist calls on the window API; the sign-in itself stays in main. */
export type TodoistWindowApi = {
  mexericaTodoistList(teamId: string): Promise<TodoistState | null>
  mexericaTodoistStart(
    teamId: string,
    purpose: TodoistPurpose,
    bots?: BotAccessChoice,
  ): Promise<void>
  mexericaTodoistSetNewBots(teamId: string, allowed: boolean): Promise<TodoistAccount>
  mexericaTodoistDisconnect(teamId: string, purpose: TodoistPurpose): Promise<{ revoked: boolean }>
  mexericaTodoistProjects(teamId: string, purpose: TodoistPurpose): Promise<TodoistProject[]>
  mexericaTodoistSaveDraftAccess(
    teamId: string,
    choice: TodoistDraftAccess,
  ): Promise<TodoistAccount>
  mexericaTodoistSetProjects(teamId: string, choice: TodoistProjectChoice): Promise<TodoistAccount>
  mexericaTodoistSetBot(
    teamId: string,
    botId: string,
    effects: TodoistEffect[],
  ): Promise<TodoistAccount>
  mexericaTodoistPreviewSync(teamId: string, choice: TodoistSyncChoice): Promise<TodoistPreview>
  mexericaTodoistStartSync(
    teamId: string,
    choice: TodoistSyncChoice & { token: string },
  ): Promise<TodoistLink>
  mexericaTodoistPauseSync(teamId: string, paused: boolean): Promise<TodoistLink>
  mexericaTodoistSyncNow(teamId: string): Promise<TodoistLink>
  mexericaTodoistResolve(teamId: string, answer: TodoistResolve): Promise<TodoistLink>
  mexericaTodoistStopSync(teamId: string): Promise<void>
  onTodoistDeepLink(cb: (payload: TodoistReturn) => void): () => void
}
