// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
export type Provider = 'capy' | 'devin' | 'cursor' | 'paradev' | 't3' | 'cloudroom'
export type Target = {
  provider: Provider
  // Capy projectId, Devin owner/repo, Cursor github URL, Paradev projectId or cloud environment ID,
  // T3 projectId, Cloudroom workspace
  project: string
  captain?: string
  organization?: string
  acuLimit?: number
  branch?: string
  host?: string // Paradev host id; 'cloud' if using a cloud environment
  agent?: string // Paradev, T3 and Cloudroom agent
  endpoint?: string // T3 https MCP endpoint, Cloudroom https address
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
export type Grant = 'status' | 'approve'
/** How a service's spend is counted; a later server may name one this app does not know. */
export type SpendUnit = 'acu' | 'credits'
/** A Bot's plans go without the card, within these caps (MEP-1421). */
export type AutoRule = { maxSteps: number; maxPerDay: number; spendLimit?: number }
export type HeldBy =
  | 'no_rule'
  | 'unattended'
  | 'untrusted'
  | 'destructive'
  | 'refused'
  | 'spend'
  | 'steps'
  | 'daily'
  | 'unrecorded'
export type Destination = {
  id: string
  name: string // project alias e.g. Checkout
  target: Target
  detail: string // verified account or project description
  grants: Record<string, Grant> // botId -> access, omit = no access
  actions: ('followUp' | 'stop' | 'steer' | 'resume')[] // 'resume': a stopped task can go on
  overview?: string[] // botIds that may read everything running in the project
  mexericaProjectId?: string // the Mexerica project its work shows in (Projects area)
  auto?: Record<string, AutoRule> // botId -> rule; absent on an older server
}
export type StepInput = {
  destination: string // destination.id or 'local'
  prompt: string
  result: boolean // bot may read summary
  after?: number // index of a PREVIOUS step, omit for parallel
}
export type Step = StepInput & {
  label: string // snapshot of destination identity
  status: 'draft' | 'queued' | 'sending' | 'cancelled' | Remote['status']
  remote?: Remote
  error?: string
  errorCode?: string
  spend?: number
  ask?: true // nobody can tell whether it started; the person answers. Absent on an older server
}
export type Plan = {
  id: string
  revision: string
  sessionId: string
  botId: string
  project: string // logical local alias
  state: 'draft' | 'active' | 'closed' | 'cancelled'
  steps: Step[]
  createdAt: string // ISO
  action?: 'followUp' | 'stop' // fixed existing destination in this case
  readOverview?: true // proposed after the Bot read conversations of a project
  sentByRule?: true // sent by the connection's rule, without the card
  heldBy?: HeldBy // why a connection with the rule still asked
}
export type Snapshot = {
  destinations: Destination[]
  plans: Plan[]
  providers: Provider[]
  services?: Provider[] // every service the server accepts; absent on an older server
  features?: string[] // absent on an older server
  overviewProviders?: Provider[]
  spendUnits?: Partial<Record<Provider, string>> // with the 'autoDispatch' feature
  autoDispatchBots?: readonly string[]
}
export type PluginOp =
  | { kind: 'reauthorize'; id: string; endpoint: string; token: string }
  | { kind: 'list'; sessionId?: string } // filter chat by sessionId, all for Plugins
  | { kind: 'connect'; name: string; target: Target; token: string; grants: Record<string, Grant> }
  | { kind: 'access'; id: string; grants: Record<string, Grant> }
  | { kind: 'overview'; id: string; bots: string[] }
  | { kind: 'autoDispatch'; id: string; botId: string; rule: AutoRule | null }
  | { kind: 'linkProject'; id: string; projectId: string | null } // the Mexerica project it shows in
  | { kind: 'projectOverview'; id: string } // the person's own read of the whole project
  | { kind: 'projectThread'; id: string; thread: string }
  | { kind: 'disconnect'; id: string }
  | { kind: 'revise'; id: string; revision: string; steps: StepInput[] }
  | { kind: 'confirm' | 'cancel'; id: string; revision: string }
  | { kind: 'refresh'; id: string }
  | { kind: 'followUp'; id: string; index: number; prompt: string; result: boolean }
  | { kind: 'stop'; id: string; index: number }
  | { kind: 'checked'; id: string; index: number } // answers a step with `ask`
  // The person's side chat with a captain of a linked Capy project (Projects area).
  | { kind: 'captains'; id: string }
  | { kind: 'captainMessages'; id: string; captain: string; before?: string; after?: string }
  | { kind: 'captainSend'; id: string; captain: string; text: string; clientKey: string }
  | { kind: 'captainStop'; id: string; captain: string }
/** One conversation of a service's project, as the person's own read returns it. */
export type ExternalThread = {
  id: string
  title: string
  status: 'working' | 'waiting' | 'idle' | 'failed'
  needsYou: boolean
  lastActivityAt: string | null
  captain?: string
  owner?: string
  issue?: string
}
export type ExternalOverview = {
  threads: ExternalThread[]
  archived: number
  more: boolean
  /** When the server read it; `stale` when it is a kept read served because a new one failed. */
  readAt?: string
  stale?: boolean
}
export type ExternalThreadDetail = ExternalThread & {
  lastReply: { text: string; at: string } | null
  activity: string[]
  pullRequests: string[]
  incomplete?: 'long_thread'
}
