import { expect, test } from 'bun:test'

import { transferMedia } from './titanos-upload'

const upload = '32179b16-24fc-4ecc-be8c-b87b9788cafb'
const asset = 'a37df485-3eb4-407f-8c77-502999cbfd2c'
const selected = {
  teamId: 'team',
  userId: 'member',
  connection: 'account',
  botId: 'bot',
  selection: '32c8d5b1-0c6c-4e78-a000-c184f0349541',
}
const bytes = new Uint8Array(
  Buffer.from(
    '89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de0000000c49444154789c63606060000000040001f61738550000000049454e44ae426082',
    'hex',
  ),
)

function fixture() {
  const calls: string[] = []
  let approved: { file_ref: string; bot_ref: string } = { file_ref: '', bot_ref: '' }
  const state = {
    status: 'awaiting_confirmation',
    expired: false,
    revoked: false,
    revokeOnStatus: false,
  }
  const access = async () => {
    if (state.revoked) throw new Error('revoked')

    return { bearer: 'fixture', proof: 'local'.repeat(8) }
  }
  const fetcher: Parameters<typeof transferMedia>[4] = async (url, init) => {
    const headers = new Headers(init?.headers)

    expect(headers.get('X-Titanos-Integration-Proof')).toHaveLength(40)
    expect(headers.has('Authorization')).toBe(true)
    if (init?.method === 'PUT') {
      calls.push('PUT')
      expect(headers.get('X-Titanos-File-Ref')).toBe(approved.file_ref)
      expect(headers.get('X-Titanos-Bot-Ref')).toBe(approved.bot_ref)
      expect(url.endsWith(`/uploads/${upload}/content`)).toBe(true)
      expect(init.body).toEqual(bytes)
      expect(headers.get('content-type')).toBe('image/png')
      expect(headers.get('content-length')).toBe(String(bytes.length))
      state.status = 'completed'

      return Response.json({ data: { status: 'completed', asset_id: asset, upload_id: upload } })
    }
    const { params } = JSON.parse(String(init?.body))
    const { name, arguments: args } = params.arguments

    calls.push(name)
    expect(params.name).toBe('titanos_call_tool')
    if (name === 'prepare_media_library_upload') {
      expect(Object.keys(args).sort((a, b) => a.localeCompare(b))).toEqual([
        'bot_ref',
        'file_ref',
        'idempotency_key',
        'mime_type',
        'sha256',
        'size_bytes',
      ])
      approved = args
    } else {
      expect(args).toEqual({ upload_id: upload })
      if (state.revokeOnStatus) state.revoked = true
      if (
        headers.get('X-Titanos-File-Ref') !== approved.file_ref ||
        headers.get('X-Titanos-Bot-Ref') !== approved.bot_ref
      )
        return Response.json({}, { status: 404 })
    }
    const data = {
      status: state.status,
      upload_id: upload,
      expires_at: new Date(Date.now() + (state.expired ? -60000 : 60000)).toISOString(),
      confirmation_path: `/conta/mcp/autorizar?media_upload=${upload}`,
      asset_id: state.status === 'completed' ? asset : undefined,
    }

    return Response.json({
      jsonrpc: '2.0',
      id: 1,
      result: { structuredContent: { result: { data } } },
    })
  }
  const run = (step: string, file = bytes, choice = selected) =>
    transferMedia(choice, step, file, access, fetcher)

  return { calls, state, run }
}

test('only an approved exact selection transfers once and returns an opaque receipt', async () => {
  const { run, state, calls } = fixture()

  expect(await run('prepare')).toEqual({ status: 'awaiting_confirmation', uploadId: upload })
  expect(await run(upload)).toEqual({ status: 'awaiting_confirmation', uploadId: upload })
  expect(calls).not.toContain('PUT')
  state.status = 'ready'
  const receipt = { status: 'completed', assetId: asset }

  expect(await run(upload)).toEqual(receipt)
  expect(await run(upload)).toEqual(receipt)
  expect(calls.filter((name) => name === 'PUT')).toHaveLength(1)
})

test('no bytes leave after change of Bot, team, account, selection, file, expiry or revocation', async () => {
  const { run, state, calls } = fixture()

  await run('prepare')
  state.status = 'ready'
  for (const key of Object.keys(selected))
    await expect(run(upload, bytes, { ...selected, [key]: 'other' })).rejects.toThrow()
  await expect(run(upload, new Uint8Array([...bytes, 1]))).rejects.toThrow()
  state.expired = true
  await expect(run(upload)).rejects.toThrow()
  state.revoked = true
  await expect(run(upload)).rejects.toThrow()
  expect(calls).not.toContain('PUT')
})

test('losing access after approval prevents the binary request', async () => {
  const { run, state, calls } = fixture()

  await run('prepare')
  state.status = 'ready'
  state.revokeOnStatus = true
  await expect(run(upload)).rejects.toThrow()
  expect(calls).toEqual(['prepare_media_library_upload', 'get_media_library_upload'])
})

test('reject non-media and over-limit input before transport', async () => {
  const { run, calls } = fixture()

  for (const file of [
    bytes.slice(0, 24),
    new Uint8Array(),
    new Uint8Array(80),
    new Uint8Array(5 * 1024 * 1024 + 1),
  ])
    await expect(run('prepare', file)).rejects.toThrow()
  expect(calls).toHaveLength(0)
})
