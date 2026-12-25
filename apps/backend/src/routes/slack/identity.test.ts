import { expect, setSystemTime, spyOn, test } from 'bun:test'

import { SLACK_USER_NAME_FAILURE_TTL_MS } from '@/lib/slack/user-profile'

import { fetchSlackChannelName } from './identity'

test('a channel name that could not be read is asked again soon', async () => {
  const start = Date.now()
  const fetch = spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(Response.json({ ok: false, error: 'missing_scope' }))
    .mockResolvedValueOnce(Response.json({ ok: true, channel: { id: 'C1', name: 'pomar' } }))
  const nameAfter = (ms: number) => {
    setSystemTime(start + ms)

    return fetchSlackChannelName('fixture-token', 'T-retry', 'C1')
  }

  try {
    expect(await nameAfter(0)).toBeNull()
    expect(await nameAfter(SLACK_USER_NAME_FAILURE_TTL_MS - 1)).toBeNull()
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(await nameAfter(SLACK_USER_NAME_FAILURE_TTL_MS)).toBe('pomar')
  } finally {
    setSystemTime()
    fetch.mockRestore()
  }
})
