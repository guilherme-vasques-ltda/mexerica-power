import { z } from 'zod'

import { readJson } from './http'

const cursor = z.string().regex(/^[a-zA-Z0-9_=.-]{1,160}$/u)
const page = z
  .object({
    limit: z.number().int().min(1).max(50).optional(),
    cursor: cursor.optional(),
  })
  .strict()
const id = z.guid()
const reads = {
  list_media_library: page,
  get_media_library_asset: z.object({ asset_id: id }).strict(),
  list_creative_projects: page,
  get_creative_project: z.object({ project_id: id }).strict(),
  get_creative_artifact_versions: page.extend({ artifact_id: id }),
}

const request = z
  .object({
    name: z.literal('titanos_call_tool'),
    arguments: z
      .object({
        name: z.enum([
          'list_media_library',
          'get_media_library_asset',
          'list_creative_projects',
          'get_creative_project',
          'get_creative_artifact_versions',
        ]),
        arguments: z.record(z.string(), z.unknown()).default({}),
      })
      .strict(),
    _meta: z.unknown().optional(),
  })
  .strict()

export function studioRead(params: unknown, scopes: readonly string[]) {
  const parsed = request.safeParse(params)

  if (!parsed.success) return null
  const { name, arguments: args } = parsed.data.arguments
  const scope =
    name === 'list_media_library' || name === 'get_media_library_asset'
      ? 'media:library:read'
      : 'creative:projects:read'

  if (!scopes.includes(scope) || !reads[name].safeParse(args).success) return null

  return { name, scope, args }
}

const tag = z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/u)
const date = z.string().datetime({ offset: true })
const web_path = z
  .string()
  .regex(/^\/chat-designer\?conversationId=\d+$/u)
  .nullable()
const asset = z.object({
  asset_id: id,
  kind: tag.nullable(),
  created_at: date,
  web_path: z.literal('/midia').nullable(),
})
const project = z.object({ project_id: id, status: tag, updated_at: date, web_path })
const artifact = z.object({
  artifact_id: id,
  type: tag,
  version: z.number().int().nonnegative(),
  status: tag,
  updated_at: date,
  slots: z.array(z.object({ slot_id: tag, status: tag })).max(32),
  slots_truncated: z.boolean().optional(),
})
const next_cursor = cursor.nullable()
const results = {
  list_media_library: z.object({ items: z.array(asset).max(50), next_cursor }),
  get_media_library_asset: asset,
  list_creative_projects: z.object({ items: z.array(project).max(50), next_cursor }),
  get_creative_project: project.extend({
    artifacts: z.array(artifact),
    artifacts_truncated: z.boolean(),
  }),
  get_creative_artifact_versions: z.object({
    artifact_id: id,
    items: z.array(artifact).max(50),
    next_cursor,
    web_path,
  }),
}
const envelope = z.object({
  jsonrpc: z.literal('2.0'),
  id: z.union([z.string().max(256), z.number().int()]),
  error: z.never().optional(),
  result: z.object({
    isError: z.literal(false).optional(),
    structuredContent: z.object({ result: z.object({ data: z.unknown().optional() }) }),
  }),
})

export async function studioResponse(
  response: Response,
  read: NonNullable<ReturnType<typeof studioRead>>,
  requestId: unknown,
) {
  const reply = envelope.safeParse(await readJson(response, 1024 * 1024))

  if (!response.ok || !reply.success || reply.data.id !== requestId) return null
  const parsed = results[read.name].safeParse(reply.data.result.structuredContent.result.data)

  if (!parsed.success) return null
  const data = parsed.data

  for (const key of ['project_id', 'artifact_id', 'asset_id'] as const) {
    if (key in read.args && Reflect.get(data, key) !== read.args[key]) return null
  }
  const structuredContent = { result: { data } }

  return Response.json(
    {
      jsonrpc: '2.0',
      id: requestId,
      result: {
        structuredContent,
        content: [{ type: 'text', text: JSON.stringify(structuredContent) }],
      },
    },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}
