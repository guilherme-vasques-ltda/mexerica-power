// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { z } from 'zod'

import { Rejected } from './adapter'

import type { Remote, Target } from './adapter'

export const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,190}$/)
export const text = z.string().max(100_000)
export const state = z.string().min(1).max(80)
const repo = /^[A-Za-z0-9_-]+\/[A-Za-z0-9_-][A-Za-z0-9_.-]*$/

export const origins = {
  capy: 'https://api.capy.ai/api/v1',
  devin: 'https://api.devin.ai/v3',
  cursor: 'https://api.cursor.com/v1',
} as const
export const capyThread = z.object({
  id,
  projectId: id.nullable(),
  status: state,
  needsYou: z.boolean().nullish(),
})
export const receipt = z.object({ id, deduped: z.boolean() })
export const devinSession = z.object({
  session_id: id,
  org_id: id.nullable(),
  status: state,
  status_detail: state.nullish(),
  is_archived: z.boolean().nullish(),
  url: z.string().max(2048),
  pull_requests: z
    .array(z.object({ pr_url: z.string().max(2048) }))
    .max(100)
    .optional(),
  structured_output: z.object({ summary: text.optional() }).nullish(),
})
export const cursorRun = z.object({
  id,
  agentId: id,
  status: state,
  result: text.optional(),
  git: z
    .object({ branches: z.array(z.object({ prUrl: z.string().max(2048).optional() })).max(500) })
    .optional(),
})
export const cursorAgent = z.object({
  id,
  url: z.string().max(2048),
  status: state,
  latestRunId: id.nullish(),
})

export function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value)

  if (!parsed.success) throw new Error('Resposta inválida do serviço de desenvolvimento.')

  return parsed.data
}
export function requireValid(value: boolean): asserts value {
  if (!value) throw new Rejected('Configuração ou entrada inválida do plugin.')
}
function validId(value: unknown): boolean {
  return id.safeParse(value).success
}
export function link(value: string, hosts: string[]): string {
  if (!URL.canParse(value)) throw new Error('Link inválido do serviço de desenvolvimento.')
  const url = new URL(value)

  if (
    url.protocol !== 'https:' ||
    !hosts.includes(url.hostname) ||
    url.username ||
    url.password ||
    url.port ||
    url.search ||
    url.hash
  ) {
    throw new Error('Link inválido do serviço de desenvolvimento.')
  }

  return url.href
}
export function validate(target: Target, provider: keyof typeof origins): void {
  requireValid(target.provider === provider)
  requireValid(
    target.endpoint === undefined && target.host === undefined && target.agent === undefined,
  )
  if (provider === 'capy') {
    requireValid(
      validId(target.project) && (target.captain === undefined || validId(target.captain)),
    )
    requireValid(
      target.organization === undefined &&
        target.acuLimit === undefined &&
        target.branch === undefined,
    )
  } else if (provider === 'devin') {
    requireValid(repo.test(target.project) && target.project.length <= 255)
    requireValid(validId(target.organization) && target.organization?.startsWith('org-') === true)
    requireValid(
      target.acuLimit === undefined || (Number.isFinite(target.acuLimit) && target.acuLimit > 0),
    )
    requireValid(target.captain === undefined && target.branch === undefined)
  } else {
    requireValid(
      /^https:\/\/github\.com\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-][A-Za-z0-9_.-]*$/.test(
        target.project,
      ) && target.project.length <= 512,
    )
    requireValid(
      target.organization === undefined &&
        target.captain === undefined &&
        target.acuLimit === undefined,
    )
    requireValid(
      target.branch === undefined ||
        (target.branch.length <= 255 &&
          /^[A-Za-z0-9][A-Za-z0-9_./-]*$/.test(target.branch) &&
          !target.branch.includes('..') &&
          !target.branch.includes('//') &&
          !target.branch.endsWith('/') &&
          !target.branch.split('/').some((part) => part.endsWith('.lock') || part.endsWith('.'))),
    )
  }
}
export function input(prompt: string, requestId: string): void {
  requireValid(typeof prompt === 'string' && prompt.trim().length > 0 && prompt.length <= 100_000)
  requireValid(validId(requestId) && requestId.length <= 64)
}
export function remoteInput(remote: Remote, run = false): void {
  requireValid(validId(remote.id) && (!run || validId(remote.runId)))
}
function clean(remote: Remote): Remote {
  return { id: remote.id, ...(remote.runId ? { runId: remote.runId } : {}), status: 'unknown' }
}
export function summary(value: string | undefined, token: string): string | undefined {
  return value?.split(token).join('[credencial removida]').slice(0, 16_000)
}
export function pr(value: string | undefined): string | undefined {
  if (!value) return undefined
  const url = link(value, ['github.com'])

  if (!/^\/[A-Za-z0-9_-]+\/[A-Za-z0-9_.-]+\/pull\/[1-9]\d*$/.test(new URL(url).pathname))
    throw new Error('PR inválido do serviço.')

  return url
}

export async function mutation(
  action: () => Promise<Remote>,
  fallback: Remote = { id: '', status: 'unknown' },
): Promise<Remote> {
  try {
    return await action()
  } catch (error) {
    if (error instanceof Rejected) throw error

    return clean(fallback)
  }
}

export type ApiRequest = (
  provider: keyof typeof origins,
  token: string,
  path: string,
  method?: string,
  body?: unknown,
  organization?: string,
) => Promise<unknown>
