// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { z } from 'zod'

import { isCredentialRejected, isInsufficientScope, Rejected } from './adapter'
import { McpClient } from './mcp-transport'

import type { Remote, Target } from './adapter'
import type { McpTransport } from './mcp-transport'

export const idSchema = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_:-]{0,199}$/)
export const uuidSchema = z.guid()
export function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value)

  if (!parsed.success) throw new Error('Invalid MCP response')

  return parsed.data
}
export function requireId(value: unknown): asserts value is string {
  if (!idSchema.safeParse(value).success) throw new Rejected('Invalid identifier')
}
export function validateInput(prompt: string, requestId: string): void {
  requireId(requestId)
  if (!prompt.trim() || prompt.length > 120_000 || prompt.includes('\0'))
    throw new Rejected('Invalid prompt')
}
export function validateBranch(branch?: string): void {
  if (
    branch !== undefined &&
    (!/^[A-Za-z0-9][A-Za-z0-9_./-]{0,199}$/.test(branch) ||
      branch.includes('..') ||
      branch.includes('//') ||
      branch.endsWith('/') ||
      branch.endsWith('.') ||
      branch.endsWith('.lock'))
  )
    throw new Rejected('Invalid branch')
}
export function t3Endpoint(raw?: string): string {
  try {
    const url = new URL(raw ?? '')

    if (
      url.protocol !== 'https:' ||
      !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.t3coderelay\.com$/.test(url.hostname) ||
      url.port ||
      url.username ||
      url.password ||
      url.pathname !== '/mcp' ||
      url.search ||
      url.hash ||
      url.href !== raw
    )
      throw new Error('Invalid endpoint')

    return url.href
  } catch {
    throw new Rejected('Use a T3 Connect HTTPS MCP URL')
  }
}
export function validateTarget(target: Target, provider: 'paradev' | 't3'): void {
  if (target.provider !== provider) throw new Rejected('Wrong provider')
  requireId(target.project)
  validateBranch(target.branch)
  if (target.organization || target.captain || target.acuLimit !== undefined)
    throw new Rejected('Unsupported target fields')
  if (provider === 't3') {
    t3Endpoint(target.endpoint)
    if (target.agent || target.host) throw new Rejected('T3 uses the project agent configuration')
  } else {
    requireId(target.host)
    requireId(target.agent)
    if (target.endpoint) throw new Rejected('Paradev endpoint is fixed')
    if (target.host === 'cloud' && !['claude', 'codex'].includes(target.agent))
      throw new Rejected('Unsupported cloud agent')
  }
}
export async function connect(
  target: Target,
  token: string,
  transport: McpTransport,
): Promise<McpClient> {
  validateTarget(target, target.provider === 't3' ? 't3' : 'paradev')
  if (target.provider === 'paradev' && !/^sk_live_[A-Za-z0-9_-]+$/.test(token))
    throw new Rejected('Invalid Paradev API key')
  const client = new McpClient(
    target.provider === 't3' ? t3Endpoint(target.endpoint) : 'https://api.paradev.com/mcp',
    token,
    transport,
  )

  try {
    await client.initialize()
  } catch (error) {
    if (isCredentialRejected(error)) {
      throw new Rejected(
        'MCP credential rejected; no task dispatched',
        error.status,
        true,
        'credential_rejected',
      )
    }
    if (isInsufficientScope(error)) {
      throw new Rejected(
        'MCP permission denied; no task dispatched',
        error.status,
        false,
        'insufficient_scope',
      )
    }
    throw new Rejected('MCP connection could not be verified; no task dispatched')
  }

  return client
}
const states: Readonly<Record<string, Remote['status']>> = {
  preparing: 'running',
  queued: 'running',
  starting: 'running',
  running: 'running',
  working: 'running',
  provisioning: 'running',
  waiting: 'waiting',
  waiting_for_input: 'waiting',
  blocked: 'waiting',
  needs_input: 'waiting',
  // Paradev's own words for a workspace's agent: a turn waiting on the person, and one that ended.
  permission: 'waiting',
  review: 'completed',
  completed: 'completed',
  idle: 'completed',
  failed: 'failed',
  error: 'failed',
  cancelled: 'stopped',
  interrupted: 'stopped',
  stopped: 'stopped',
  rolled_back: 'stopped',
}

export function state(raw: string | null | undefined): Remote['status'] {
  return Object.hasOwn(states, raw ?? '') ? states[raw ?? '']! : 'unknown'
}
export function summary(value: string | undefined, token: string): string | undefined {
  return value
    ?.split(token)
    .join('[redacted]')
    .replace(/(?:Bearer\s+|sk_live_)[a-z0-9._~+/-]+/gi, '[redacted]')
    .slice(0, 12_000)
}
export async function dispatch(
  client: McpClient,
  name: string,
  args: Record<string, unknown>,
  fallback: Remote,
  decode: (value: unknown) => Remote,
): Promise<Remote> {
  try {
    return decode(await client.call(name, args))
  } catch (error) {
    if (error instanceof Rejected) throw error

    return {
      ...fallback,
      status: 'unknown',
      summary: 'Resultado do envio desconhecido. Não reenviar automaticamente.',
    }
  }
}
