// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { AgentClientMeta } from '@/lib/agent/db'
import type { CliTokenPrincipal } from '@/lib/identity/cli-tokens'

export type McpCallContext = {
  userId: string
  /** Optional server-derived team scope for team-wide authorization checks. */
  teamId?: string
  // Who is calling: the OAuth client registration (Claude Code, Codex, …) when
  // the caller came through the OAuth flow, else just the HTTP User-Agent.
  client?: AgentClientMeta
  // The CLI token principal the caller signed in with; its bearer never reaches a run.
  cliToken?: { principal: CliTokenPrincipal }
  // A JWT minted for an agent run of this person, not the person themself.
  agentRun?: true
  /** The conversation that agent speaks for, as authentication found it (MEP-1574). */
  observer?: string
}
