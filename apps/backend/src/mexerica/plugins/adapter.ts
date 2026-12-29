// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
export type Provider = 'capy' | 'devin' | 'cursor' | 'paradev' | 't3' | 'cloudroom'
export type Target = {
  provider: Provider
  // Capy projectId, Devin owner/repo, Cursor github URL, Paradev projectId or cloud environment ID, T3 projectId, Cloudroom workspace
  project: string
  captain?: string
  organization?: string
  acuLimit?: number
  branch?: string
  host?: string // Paradev host id; 'cloud' if using a cloud environment
  agent?: string // Paradev and T3 agent, Cloudroom harness
  endpoint?: string // T3 https MCP endpoint, Cloudroom core HTTPS address
}
export type Remote = {
  id: string
  runId?: string
  remoteQueued?: true
  url?: string
  status: 'running' | 'waiting' | 'completed' | 'failed' | 'stopped' | 'unknown'
  summary?: string
  pr?: string
}
export type Adapter = {
  // Validate target syntax without network. Throw safe Error on bad config.
  validate(target: Target): void
  // Validate credentials/access without side effects. Return nonsecret description for confirmation.
  verify(target: Target, token: string): Promise<string>
  launch(target: Target, token: string, prompt: string, requestId: string): Promise<Remote>
  status(target: Target, token: string, remote: Remote, includeResult: boolean): Promise<Remote>
  followUp?(
    target: Target,
    token: string,
    remote: Remote,
    prompt: string,
    requestId: string,
  ): Promise<Remote>
  // `ours`: a task this server sent and checked then; interrupt it without reading it first.
  stop?(target: Target, token: string, remote: Remote, ours?: boolean): Promise<Remote>
  // What the task spent so far in the service's unit; undefined when the service did not say.
  spend?(target: Target, token: string, remote: Remote): Promise<number | undefined>
  // Turn what the person typed into the service's own ids (Capy: project code to id), no side effects.
  resolve?(target: Target, token: string): Promise<Target>
  // Read-only view of everything running in the target project, not only Mexerica's own tasks.
  overview?(target: Target, token: string): Promise<ProjectOverview>
  // One work item of that project. `from` is an opaque resume point the adapter returned before.
  thread?(
    target: Target,
    token: string,
    id: string,
    from?: string,
  ): Promise<{ detail: ThreadDetail; from?: string }>
  // Whether a work item belongs to the target project; reads its header only.
  owns?(target: Target, token: string, id: string): Promise<boolean>
  // The person's conversation with a captain of the target project: text only.
  captains?(target: Target, token: string): Promise<Captain[]>
  captainMessages?(
    target: Target,
    token: string,
    captain: string,
    // `spend` is told of each request made to the service, which the caller counts.
    at?: { before?: string; after?: string; spend?: () => void },
  ): Promise<ChatPage>
  captainSend?(
    target: Target,
    token: string,
    captain: string,
    text: string,
    clientKey: string,
  ): Promise<{ deduped: boolean }>
  captainStop?(target: Target, token: string, captain: string): Promise<void>
}
export type Captain = {
  id: string
  name: string
  face?: string
  status: ProjectThread['status']
  needsYou: boolean
  // The question waiting for the person, when it is one they may answer in text.
  ask?: string
}
export type ChatMessage = {
  id: string
  from: 'person' | 'captain'
  author?: string
  text: string
  at: string | null
}
// `older` and `newer` are the service's opaque cursors; `partial` when the newest was not reached.
export type ChatPage = {
  messages: ChatMessage[]
  older: string | null
  newer: string | null
  partial?: true
}
export type ProjectThread = {
  id: string
  title: string
  status: 'working' | 'waiting' | 'idle' | 'failed'
  needsYou: boolean
  lastActivityAt: string | null
  captain?: string
  owner?: string
  issue?: string
}
export type ProjectOverview = { threads: ProjectThread[]; archived: number; more: boolean }
export type ThreadDetail = ProjectThread & {
  lastReply: { text: string; at: string } | null
  activity: string[]
  pullRequests: string[]
  // Set when the newest reply could not be reached; never shows an older one as the last.
  incomplete?: 'long_thread'
}
/** Whether the service can show everything running in a project. */
export const viewsProjects = (adapter: Adapter) =>
  typeof adapter.overview === 'function' && typeof adapter.thread === 'function'
export type RejectionReason = 'credential_rejected' | 'insufficient_scope'

// Throw ONLY on explicit denial before launch (e.g. validation, HTTP 400/401/403/404), avoid leaking secrets.
export class Rejected extends Error {
  constructor(
    message: string,
    // The service's HTTP status, when the denial came from it.
    readonly status?: number,
    readonly reauthorizationRequired = false,
    readonly reason?: RejectionReason,
  ) {
    super(message)
  }
}

export const isCredentialRejected = (error: unknown): error is Rejected =>
  error instanceof Rejected &&
  (error.reauthorizationRequired || error.reason === 'credential_rejected' || error.status === 401)

export const isInsufficientScope = (error: unknown): error is Rejected =>
  error instanceof Rejected &&
  !error.reauthorizationRequired &&
  error.reason !== 'credential_rejected' &&
  error.status !== 401 &&
  (error.reason === 'insufficient_scope' || error.status === 403)
// The destination exists but does not fit the rest of the target (Capy Captain outside the project).
export class Mismatch extends Rejected {}
// What the person typed matches more than one destination; nothing is chosen.
export class Ambiguous extends Rejected {}
// The address the person typed is not reachable from this server (private, loopback, link-local).
export class Blocked extends Rejected {}
