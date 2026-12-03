// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The resource path is built from event-payload values with the tenant token
// already attached, so a segment that rewrites the path reaches an arbitrary
// open-apis endpoint as us. Encoding alone does not stop it:
// encodeURIComponent('..') is '..', and new URL() then normalizes it away.
import { describe, expect, spyOn, test } from 'bun:test'

import { isSafePathSegment, uploadLarkFile, uploadLarkImage } from './api'
import * as apiCore from './api-core'

test.each([
  { part: 'image', mediaType: 'image/png', upload: uploadLarkImage, path: 'images', name: 'image' },
  {
    part: 'file',
    mediaType: 'application/octet-stream',
    upload: uploadLarkFile,
    path: 'files',
    name: 'sample.bin',
  },
])('uploads the exact bytes for a Lark $part', async ({ part, mediaType, upload, path, name }) => {
  const bytes = Buffer.from([0, 1, 2, 3, 0]).subarray(1, 4)

  using credentials = spyOn(apiCore, 'getTenantAccessToken').mockResolvedValue('fixture')
  using fetchUpload = spyOn(globalThis, 'fetch').mockResolvedValue(
    Response.json({ code: 0, data: { [`${part}_key`]: 'example' } }),
  )

  expect(
    await upload({
      ctx: { appId: 'example', appSecret: 'fixture', domain: 'larksuite' },
      bytes,
      contentType: mediaType,
      fileName: name,
    }),
  ).toBe('example')
  expect(credentials).toHaveBeenCalledTimes(1)
  expect(fetchUpload).toHaveBeenCalledTimes(1)
  const [url, request] = fetchUpload.mock.calls[0]!

  if (typeof url !== 'string') throw new Error('Expected upload URL')
  expect(url).toEndWith(`/open-apis/im/v1/${path}`)
  expect(request?.method).toBe('POST')
  if (!(request?.body instanceof FormData)) throw new Error('Expected multipart upload')
  const file = request.body.get(part)

  if (!(file instanceof File)) throw new Error('Expected multipart file')
  expect(file.name).toBe(name)
  expect(file.type).toBe(mediaType)
  expect(file.size).toBe(3)
  expect(new Uint8Array(await file.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]))
})

describe('isSafePathSegment', () => {
  test('accepts the shapes Lark actually issues', () => {
    expect(isSafePathSegment('om_dc13264520392913993dd051dba21dcf')).toBe(true)
    expect(isSafePathSegment('file_v3_00g0_1a2b-3c4d')).toBe(true)
    expect(isSafePathSegment('img_v2_041b28e3')).toBe(true)
  })

  test('rejects traversal that survives percent-encoding', () => {
    // The case the encoding-only fix missed.
    expect(encodeURIComponent('..')).toBe('..')
    expect(isSafePathSegment('..')).toBe(false)
    expect(isSafePathSegment('../../v1/chats')).toBe(false)
  })

  test('rejects anything that could add a path segment or query', () => {
    for (const value of ['a/b', 'a%2Fb', 'a?b=1', 'a#b', 'a b', '', '.']) {
      expect(isSafePathSegment(value)).toBe(false)
    }
  })
})
