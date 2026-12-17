// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { expect, spyOn, test } from 'bun:test'

import { fetchSlackChannelHistory, postSlackMessage, updateSlackMessage } from './messaging'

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
