// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { AgentSessionOrigin } from '@/lib/agent/message-origin'
import type { NuphosTeamRole, NuphosUser, NuphosTeam } from '@/lib/identity'
import type { CliTokenPrincipal } from '@/lib/identity/cli-tokens'

/** What authentication leaves on a request, readable by any route below the middleware. */
export type AuthVariables = {
  userId: string
  userEmail: string
  userName: string
  user: NuphosUser
  authToken: string
  /** `signInTime()` from before the bearer was checked: what this request issues is dated so. */
  signedInAt?: Date
  /** Scoped Claude-runtime token metadata; absent for normal user sessions. */
  previewConversationOwnerUserId?: string
  /** Immutable turn key and origin bound to the caller's preview MCP token. */
  previewTurnKey?: string
  previewTurnOrigin?: AgentSessionOrigin
  /** An exchanged conversation token's credential limit (`lim`). */
  previewCredentialLimit?: Readonly<Record<string, readonly string[]>>
  /** Set when the request came with a stored CLI token rather than a session. */
  cliToken?: CliTokenPrincipal
  /** The request came with a token the backend minted for an agent run, not a sign-in. */
  agentRun?: true
  /**
   * Mexerica (MEP-1574): the conversation an agent's credential speaks for, '' when it names none. Set
   * only by `asAgent` from what the server signed or stored; absent for a person or an app.
   */
  reservedObserver?: string
  /** The sign-in session behind the request; absent for CLI and agent-run tokens. */
  sessionId?: string
}

export type TeamAuthVariables = AuthVariables & {
  teamId: string
  teamRole: NuphosTeamRole
  team: NuphosTeam
  /** Set for a conversation that acts for someone besides the caller: whether each of them is an Admin or Editor now. */
  conversationMayUseShared?: boolean
  /** Set when a shared connection was refused for that reason, which the answer then says. */
  sharedConnectionRefused?: true
}
