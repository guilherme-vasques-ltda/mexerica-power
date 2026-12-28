import { z } from 'zod'

import { AppError } from '@/lib/errors'

import { readOrdinaryReply } from '../mcp-discovery/ordinary-reply'

import { defaultFetch } from './http'

import type { OAuthFetch } from './http'
import type { OfficialMcpProvider } from './providers'

export const NEON_PROTOCOL = '2025-11-25'
export const REQUEST_ID = 1
const PROOF_TIMEOUT_MS = 15_000
/** Neon's refusal of a call without a project on a connection that reaches all of them. */
const ALL_PROJECTS = /not scoped to a project/iu

const refusal = z.object({
  isError: z.literal(true),
  content: z.array(z.object({ type: z.string(), text: z.string().optional() })),
})
const listing = z.object({
  isError: z.literal(false).optional(),
  structuredContent: z.object({
    data: z.array(z.object({ project_id: z.string().min(1).max(100) })).max(200),
  }),
})

export type NeonRequest = { url: string; headers: Record<string, string>; body: string }

/** One request to Neon, with the parameters that tighten the connection for it. */
export function neonRequest(
  provider: OfficialMcpProvider,
  token: string,
  narrowed: Record<string, string>,
  message: { method: string; params: object },
): NeonRequest {
  const address = new URL(provider.resource)

  for (const [name, value] of Object.entries(narrowed)) address.searchParams.set(name, value)

  return {
    url: address.href,
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      'mcp-protocol-version': NEON_PROTOCOL,
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: REQUEST_ID, ...message }),
  }
}

/** What an access reaches: the one project it is for, more than that, or an answer that proves nothing. */
export type Reach = { project: string } | 'wide' | 'unproven'

/**
 * Neon answers a call that names no project only for the one the person chose, and refuses it on a
 * connection that reaches all of them. Throws when Neon gives no answer.
 */
export async function reachOf(
  provider: OfficialMcpProvider,
  token: string,
  post: (request: NeonRequest) => Promise<Response>,
  signal: AbortSignal,
): Promise<Reach> {
  const request = neonRequest(
    provider,
    token,
    { readonly: 'true', category: 'branches', secrets: 'none' },
    { method: 'tools/call', params: { name: 'list_branches', arguments: { limit: 200 } } },
  )
  const result = await readOrdinaryReply(await post(request), REQUEST_ID, signal)
  const refused = refusal.safeParse(result)

  if (refused.success && refused.data.content.some(({ text }) => ALL_PROJECTS.test(text ?? '')))
    return 'wide'
  const listed = listing.safeParse(result)
  const rows = listed.success ? listed.data.structuredContent.data : []
  const [project, ...others] = new Set(rows.map((row) => row.project_id))

  if (others.length > 0) return 'wide'

  return project ? { project } : 'unproven'
}

/**
 * Proves, before an account is kept, that a sign-in reaches one project only. The sign-in's own
 * answer does not say which access the person picked, so anything but that proof gives the access
 * back and refuses it. Returns the project, which every later call is held to.
 */
export async function assertOneProject(
  provider: OfficialMcpProvider,
  token: string,
  giveBack: () => Promise<unknown>,
  fetchImpl: OAuthFetch = defaultFetch,
): Promise<string> {
  const signal = AbortSignal.timeout(PROOF_TIMEOUT_MS)
  const reach = await reachOf(
    provider,
    token,
    ({ url, ...request }) => fetchImpl(url, { method: 'POST', ...request, signal }),
    signal,
  ).catch(() => null)

  if (reach && typeof reach === 'object') return reach.project
  await giveBack()
  if (!reach) throw new AppError(503, 'official_mcp_busy', 'Neon did not answer; try again shortly')
  throw new AppError(
    409,
    'official_mcp_one_project',
    'Choose One project and keep the Branches category on the Neon page',
  )
}
