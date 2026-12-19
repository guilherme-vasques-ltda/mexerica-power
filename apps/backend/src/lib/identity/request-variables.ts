import type { NuphosTeamRole, NuphosUser, NuphosTeam } from '@/lib/identity'
import type { CliTokenPrincipal } from '@/lib/identity/cli-tokens'

/** What authentication leaves on a request, readable by any route below the middleware. */
export type AuthVariables = {
  userId: string
  userEmail: string
  userName: string
  user: NuphosUser
  authToken: string
  /** Scoped Claude-runtime token metadata; absent for normal user sessions. */
  previewConversationOwnerUserId?: string
  /** An exchanged conversation token's credential limit (`lim`). */
  previewCredentialLimit?: Readonly<Record<string, readonly string[]>>
  /** Set when the request came with a stored CLI token rather than a session. */
  cliToken?: CliTokenPrincipal
  /** The request came with a token the backend minted for an agent run, not a sign-in. */
  agentRun?: true
  /** The sign-in session behind the request; absent for CLI and agent-run tokens. */
  sessionId?: string
}

export type TeamAuthVariables = AuthVariables & {
  teamId: string
  teamRole: NuphosTeamRole
  team: NuphosTeam
}
