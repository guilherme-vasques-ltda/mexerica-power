// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { expect, spyOn, test } from 'bun:test'

import {
  fetchSlackChannelHistory,
  fetchSlackThreadReplies,
  postSlackMessage,
  updateSlackMessage,
} from './messaging'

test('channel history forwards bounds and cursor and retains Slack pagination', async () => {
  const requests: URL[] = []
  const respond = (input: Parameters<typeof globalThis.fetch>[0]) => {
    requests.push(new URL(input instanceof Request ? input.url : input))

    return Promise.resolve(
      Response.json({
        ok: true,
        messages: [{ ts: '99.1', text: 'Channel discussion outside the thread' }],
        has_more: true,
        response_metadata: { next_cursor: 'next-page' },
      }),
    )
  }
  const fetch = spyOn(globalThis, 'fetch').mockImplementation(
    Object.assign(respond, { preconnect: globalThis.fetch.preconnect }),
  )

  try {
    const page = await fetchSlackChannelHistory({
      token: 'test-token',
      channel: 'C1',
      oldest: '90.1',
      latest: '100.1',
      cursor: 'current-page',
      limit: 15,
    })

    expect(requests[0]?.pathname).toBe('/api/conversations.history')
    expect(Object.fromEntries(requests[0]!.searchParams)).toEqual({
      channel: 'C1',
      limit: '15',
      oldest: '90.1',
      latest: '100.1',
      cursor: 'current-page',
    })
    expect(page).toEqual({
      messages: [{ ts: '99.1', text: 'Channel discussion outside the thread' }],
      hasMore: true,
      nextCursor: 'next-page',
    })
  } finally {
    fetch.mockRestore()
  }
})

test('updateSlackMessage forwards AbortSignal into fetch and aborts when caller signal fires', async () => {
  const controller = new AbortController()
  let receivedSignal: AbortSignal | null | undefined
  const respond = (
    _input: Parameters<typeof globalThis.fetch>[0],
    init?: Parameters<typeof globalThis.fetch>[1],
  ) => {
    receivedSignal = init?.signal

    return new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener(
        'abort',
        () => {
          reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }))
        },
        { once: true },
      )
    })
  }
  const fetch = spyOn(globalThis, 'fetch').mockImplementation(
    Object.assign(respond, { preconnect: globalThis.fetch.preconnect }),
  )

  try {
    const pending = updateSlackMessage({
      token: 'test-token',
      channel: 'C1',
      ts: '1700.1',
      text: 'Updated',
      signal: controller.signal,
    })

    expect(receivedSignal).toBeInstanceOf(AbortSignal)
    expect(receivedSignal?.aborted).toBe(false)
    controller.abort()
    expect(receivedSignal?.aborted).toBe(true)
    await expect(pending).rejects.toThrow('Slack chat.update request failed')

    const postController = new AbortController()
    const pendingPost = postSlackMessage({
      token: 'test-token',
      channel: 'C1',
      text: 'Posted',
      signal: postController.signal,
    })

    expect(receivedSignal).toBeInstanceOf(AbortSignal)
    expect(receivedSignal?.aborted).toBe(false)
    postController.abort()
    expect(receivedSignal?.aborted).toBe(true)
    await expect(pendingPost).rejects.toThrow('Slack chat.postMessage request failed')
  } finally {
    fetch.mockRestore()
  }
})

test('fetchSlackThreadReplies treats non-empty next_cursor as hasMore even when has_more is false and supports single-page cursor resumption', async () => {
  const requests: URL[] = []
  let call = 0
  const respond = (input: Parameters<typeof globalThis.fetch>[0]) => {
    requests.push(new URL(input instanceof Request ? input.url : input))
    call += 1
    if (call === 1) {
      // Slack omits or sets has_more: false while still returning a non-empty next_cursor.
      return Promise.resolve(
        Response.json({
          ok: true,
          messages: [{ ts: '1700.0' }, { ts: '1700.1' }, { ts: '1700.2' }],
          has_more: false,
          response_metadata: { next_cursor: '  cursor-page-2  ' },
        }),
      )
    }

    return Promise.resolve(
      Response.json({
        ok: true,
        messages: [{ ts: '1700.3' }],
        has_more: false,
        response_metadata: { next_cursor: '   ' },
      }),
    )
  }
  const fetch = spyOn(globalThis, 'fetch').mockImplementation(
    Object.assign(respond, { preconnect: globalThis.fetch.preconnect }),
  )

  try {
    const page1 = await fetchSlackThreadReplies({
      token: 'test-token',
      channel: 'C1',
      threadTs: '1700.0',
      oldest: '1699',
      maxMessages: 2,
      maxPages: 1,
    })

    expect(requests).toHaveLength(1)
    expect(requests[0]?.pathname).toBe('/api/conversations.replies')
    expect(Object.fromEntries(requests[0]!.searchParams)).toEqual({
      channel: 'C1',
      ts: '1700.0',
      limit: '2',
      oldest: '1699',
    })
    // Single-page mode preserves all messages returned on that page (e.g. parent + limit replies)
    // and promotes non-empty next_cursor into hasMore: true.
    expect(page1).toEqual({
      messages: [{ ts: '1700.0' }, { ts: '1700.1' }, { ts: '1700.2' }],
      hasMore: true,
      nextCursor: 'cursor-page-2',
    })

    const page2 = await fetchSlackThreadReplies({
      token: 'test-token',
      channel: 'C1',
      threadTs: '1700.0',
      oldest: '1699',
      cursor: page1.nextCursor,
      maxMessages: 2,
      maxPages: 1,
    })

    expect(requests).toHaveLength(2)
    expect(Object.fromEntries(requests[1]!.searchParams)).toEqual({
      channel: 'C1',
      ts: '1700.0',
      limit: '2',
      oldest: '1699',
      cursor: 'cursor-page-2',
    })
    expect(page2).toEqual({
      messages: [{ ts: '1700.3' }],
      hasMore: false,
    })
  } finally {
    fetch.mockRestore()
  }
})

test('fetchSlackThreadReplies preserves Retry-After ms on HTTP 429 and marks non-boolean ok as inconclusive', async () => {
  let call = 0
  const respond = () => {
    call += 1
    if (call === 1) {
      return Promise.resolve(
        new Response(JSON.stringify({ ok: false, error: 'ratelimited' }), {
          status: 429,
          headers: { 'content-type': 'application/json', 'retry-after': '60' },
        }),
      )
    }
    if (call === 2) {
      // HTTP 429 with empty/non-JSON body still preserves Retry-After.
      return Promise.resolve(new Response('', { status: 429, headers: { 'retry-after': '45' } }))
    }

    // HTTP 200 with malformed non-boolean ok must NOT be classified as a structured slackError refusal.
    return Promise.resolve(Response.json({ error: 'unexpected_proxy_payload' }))
  }
  const fetch = spyOn(globalThis, 'fetch').mockImplementation(
    Object.assign(respond, { preconnect: globalThis.fetch.preconnect }),
  )

  try {
    let err1: unknown

    try {
      await fetchSlackThreadReplies({ token: 't', channel: 'C1', threadTs: '1700.0', maxPages: 1 })
    } catch (error) {
      err1 = error
    }
    expect((err1 as { cause?: Record<string, unknown> }).cause).toMatchObject({
      httpStatus: 429,
      slackError: 'ratelimited',
      retryAfterMs: 60_000,
    })

    let err2: unknown

    try {
      await fetchSlackThreadReplies({ token: 't', channel: 'C1', threadTs: '1700.0', maxPages: 1 })
    } catch (error) {
      err2 = error
    }
    expect((err2 as { cause?: Record<string, unknown> }).cause).toMatchObject({
      httpStatus: 429,
      retryAfterMs: 45_000,
    })

    let err3: unknown

    try {
      await fetchSlackThreadReplies({ token: 't', channel: 'C1', threadTs: '1700.0', maxPages: 1 })
    } catch (error) {
      err3 = error
    }
    expect((err3 as { cause?: Record<string, unknown> }).cause).toMatchObject({
      httpStatus: 200,
      slackError: undefined,
    })
  } finally {
    fetch.mockRestore()
  }
})
