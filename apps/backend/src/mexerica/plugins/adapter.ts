// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
export type Provider = 'capy' | 'devin' | 'cursor' | 'paradev' | 't3'
export type Target = {
  provider: Provider
  // Capy projectId, Devin owner/repo, Cursor github URL, Paradev projectId or cloud environment ID, T3 projectId
  project: string
  captain?: string
  organization?: string
  acuLimit?: number
  branch?: string
  host?: string // Paradev host id; 'cloud' if using a cloud environment
  agent?: string // Paradev and T3 agent
  endpoint?: string // T3 https MCP endpoint
}
export type Remote = {
  id: string
  runId?: string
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
  stop?(target: Target, token: string, remote: Remote): Promise<Remote>
}
// Throw ONLY on explicit denial before launch (e.g. validation, HTTP 400/401/403/404), avoid leaking secrets.
export class Rejected extends Error {}
