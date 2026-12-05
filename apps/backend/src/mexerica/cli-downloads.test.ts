import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from 'bun:test'

import {
  CLI_DOWNLOADS_URL,
  latestPublishedCli,
  resetCliDownloadsCache,
} from '@/mexerica/cli-downloads'

let fetchSpy: ReturnType<typeof spyOn<typeof globalThis, 'fetch'>>

beforeEach(() => {
  resetCliDownloadsCache()
})

afterEach(() => {
  fetchSpy.mockRestore()
  mock.restore()
})

function answer(body: string, status = 200) {
  fetchSpy = spyOn(globalThis, 'fetch').mockImplementation((() =>
    Promise.resolve(new Response(body, { status }))) as unknown as typeof fetch)
}

describe('latestPublishedCli', () => {
  test('reads the version the download site names as latest', async () => {
    answer('0.36.3\n')

    expect(await latestPublishedCli()).toEqual({
      version: '0.36.3',
      url: `${CLI_DOWNLOADS_URL}/v0.36.3`,
      body: '',
    })
    expect(String(fetchSpy.mock.calls[0]?.[0])).toBe('https://download.mexerica.app/cli/latest')
    expect(fetchSpy.mock.calls[0]?.[1]?.redirect).toBe('error')
  })

  test('refuses anything but a plain stable version', async () => {
    for (const body of ['0.36.3-beta.1', 'v0.36.3', '<html>', '0.36', '01.2.3', '']) {
      resetCliDownloadsCache()
      answer(body)
      expect(await latestPublishedCli()).toBeNull()
      fetchSpy.mockRestore()
    }
    answer('')
  })

  test('is null when the download site does not answer 200', async () => {
    answer('missing', 404)

    expect(await latestPublishedCli()).toBeNull()
  })

  test('serves one read for a while', async () => {
    answer('1.2.3')
    await latestPublishedCli()
    await latestPublishedCli()

    expect(fetchSpy).toHaveBeenCalledTimes(1)
  })
})
