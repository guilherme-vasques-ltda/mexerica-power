import { createHash } from 'node:crypto'

import { z } from 'zod'

import { toolError, toolResult } from '@/lib/mcp/protocol'
import { findSecrets } from '@/lib/secrets/scan'

import { connectorDigest, resourceMcpCall, resourceMcpList } from './resource-mcp'
import { resourceScript, resourceSkill, resourceSkills } from './resource-skills'

import type { ChatGrant } from './actions'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { ToolHandler } from '@/lib/mcp/protocol'

const digest = z.string().regex(/^[a-f0-9]{64}$/u)
const selected = z.object({ id: digest, hash: digest }).strict()
const operation = z.discriminatedUnion('action', [
  z.object({ action: z.literal('list_resources') }).strict(),
  selected.extend({ action: z.literal('read_skill') }),
  selected.extend({
    action: z.literal('run_skill_script'),
    path: z.string().min(1).max(256),
    scriptHash: digest,
  }),
  selected.extend({ action: z.literal('call_connector'), args: z.record(z.string(), z.unknown()) }),
])
const input = z.object({ runtimeId: z.string(), hash: digest, request: operation }).strict()
const sha = (bytes: string | Buffer) => createHash('sha256').update(bytes).digest('hex')
const denied = () => toolError('Resource unavailable.')

export async function resourceCatalog(ctx: PreviewToolContext, signal: AbortSignal) {
  const [connectors, skills] = await Promise.all([
    resourceMcpList(ctx, signal),
    resourceSkills(ctx),
  ])

  signal.throwIfAborted()
  const order = (a: { id: string }, b: { id: string }) => a.id.localeCompare(b.id)
  const catalog = {
    connectors: connectors
      .map(({ id, hash, name, description, parameters }) => ({
        id,
        hash,
        name,
        description,
        parameters,
      }))
      .sort(order),
    skills: skills
      .map(({ id, hash, name, author, scripts }) => ({
        id,
        hash,
        name,
        author,
        scripts: scripts
          .filter(({ path }) => /\.(?:sh|bash)$/u.test(path))
          .map(({ path, hash: version }) => ({ path, hash: version })),
      }))
      .sort(order),
  }
  const encoded = JSON.stringify(catalog)

  if (Buffer.byteLength(encoded) > 32768 || (await findSecrets(encoded)).length)
    throw new Error('Resource catalog unavailable.')

  return { catalog, hash: sha(encoded), connectorDigest: connectorDigest(connectors) }
}

export function resourceAccess(
  ctx: PreviewToolContext,
  grant: ChatGrant,
  connection: AbortSignal,
  check: ToolHandler,
): ToolHandler {
  return async (raw) => {
    try {
      const parsed = input.safeParse(raw)
      const offer = grant.workspace

      if (
        !parsed.success ||
        offer?.version !== 4 ||
        !offer.catalog ||
        Buffer.byteLength(JSON.stringify(raw)) > 8192
      )
        return denied()
      const { runtimeId, hash, request } = parsed.data
      const { action } = request
      const signal = AbortSignal.any([connection, AbortSignal.timeout(25000)])
      const authorized = async () => {
        if (signal.aborted) return false
        const result = await check({ runtimeId, hash, action })

        return !signal.aborted && !result.isError && Boolean(result.structuredContent)
      }

      if (!(await authorized())) return denied()
      const live = await resourceCatalog(ctx, signal)

      if (live.hash !== offer.catalog || !(await authorized())) return denied()
      const reply = async (value: unknown) =>
        (await authorized()) ? toolResult({ hash, action, value }) : denied()

      if (request.action === 'list_resources') return await reply(live.catalog)
      const matches = (row: { id: string; hash: string }) =>
        row.id === request.id && row.hash === request.hash

      if (request.action === 'call_connector') {
        if (
          !live.catalog.connectors.some(matches) ||
          (await findSecrets(JSON.stringify(request.args))).length
        )
          return denied()
        const value = await resourceMcpCall(
          ctx,
          { id: request.id, hash: request.hash, args: request.args },
          signal,
          authorized,
        )

        if ((await findSecrets(value)).length) return denied()

        return await reply(value)
      }
      const skill = live.catalog.skills.find(matches)

      if (!skill) return denied()
      if (request.action === 'read_skill')
        return await reply(await resourceSkill(ctx, skill.id, skill.hash))
      if (!skill.scripts.some((s) => s.path === request.path && s.hash === request.scriptHash))
        return denied()
      const bytes = await resourceScript(
        ctx,
        skill.id,
        skill.hash,
        request.path,
        request.scriptHash,
      )

      if (bytes.length > 1024 || sha(bytes) !== request.scriptHash) return denied()

      return await reply(bytes.toString('base64'))
    } catch {
      return denied()
    }
  }
}
