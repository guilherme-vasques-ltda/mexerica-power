import { expect, test } from 'bun:test'

import { checkBody } from './policy'
import { OFFICIAL_MCP_PROVIDERS } from './providers'
import { studioRead, studioResponse } from './titanos-studio'

const provider = OFFICIAL_MCP_PROVIDERS.titanos
const id = 'e1b8d327-c444-4bb5-9d81-de293d423001'

test('project continuity keeps slots and versions, never upstream text, names or binary content', async () => {
  const updated_at = '2026-01-02T03:04:05Z'
  const read = studioRead(call('get_creative_project', { project_id: id }).params, [
    'creative:projects:read',
  ])!
  const artifact = {
    artifact_id: id,
    type: 'cover',
    status: 'ready',
    version: 2,
    updated_at,
    slots: [{ slot_id: '1', status: 'ready' }],
  }
  const data = {
    project_id: id,
    status: 'ready',
    updated_at,
    artifacts: [artifact],
    artifacts_truncated: false,
    web_path: '/chat-designer?conversationId=42',
  }
  const response = (value: unknown) =>
    Response.json({
      jsonrpc: '2.0',
      id: 1,
      result: {
        content: [{ type: 'image', data: 'private' }],
        structuredContent: { result: { data: value } },
      },
    })
  const clean = await studioResponse(
    response({ ...data, name: 'private', artifacts: [{ ...artifact, url: 'private' }] }),
    read,
    1,
  )
  const result = await clean?.json()

  expect(result).toMatchObject({ result: { structuredContent: { result: { data } } } })
  expect(JSON.stringify(result)).not.toContain('private')
  expect(await studioResponse(response({ ...data, web_path: '//other' }), read, 1)).toBeNull()
  expect(
    await studioResponse(
      response({ ...data, project_id: 'b70bafaa-b839-4278-b6a6-6679cb386452' }),
      read,
      1,
    ),
  ).toBeNull()
})
const encode = (value: unknown) => Buffer.from(JSON.stringify(value))
const call = (name: string, args: object) => ({
  jsonrpc: '2.0',
  id: 1,
  method: 'tools/call',
  params: { name: 'titanos_call_tool', arguments: { name, arguments: args } },
})

test('each Studio read requires its own scope and one closed request', () => {
  for (const [name, args, scope] of [
    ['list_media_library', {}, 'media:library:read'],
    ['get_media_library_asset', { asset_id: id }, 'media:library:read'],
    ['list_creative_projects', { limit: 50, cursor: 'next' }, 'creative:projects:read'],
    ['get_creative_project', { project_id: id }, 'creative:projects:read'],
    ['get_creative_artifact_versions', { artifact_id: id, limit: 1 }, 'creative:projects:read'],
  ] as const) {
    const request = call(name, args)

    expect(checkBody(provider, encode(request))).toMatchObject({ allowed: false })
    expect(checkBody(provider, encode(request), [scope])).toMatchObject({
      allowed: true,
      calls: 1,
      studio: { name, scope },
    })
    for (const invalid of [
      [request],
      call(name, { ...args, organization_id: id }),
      call(name, { ...args, limit: 51 }),
      { ...request, params: { name, arguments: args } },
    ])
      expect(checkBody(provider, encode(invalid), [scope])).toMatchObject({ allowed: false })
  }
})

test('no upload, generic tool, invalid ID or cursor can use the Studio reads', () => {
  for (const request of [
    call('get_media_library_asset', { asset_id: '../other' }),
    call('list_creative_projects', { cursor: 'x'.repeat(161) }),
    call('prepare_media_library_upload', {}),
    call('get_media_library_upload', {}),
    call('titanos_call_tool', {}),
    call('publish', {}),
  ])
    expect(
      checkBody(provider, encode(request), [
        'media:library:read',
        'creative:projects:read',
        'media:library:upload',
      ]),
    ).toMatchObject({ allowed: false })
})
