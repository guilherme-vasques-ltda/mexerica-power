import { afterEach, describe, expect, spyOn, test } from 'bun:test'

import { config } from '@/config'
import * as transfers from '@/lib/file-transfer/service'
import * as images from '@/mexerica/images/files'

import { keepScreen, shareScreen } from './deliver'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { ImageFiles } from '@/mexerica/images/orders'

const ctx = {
  userId: '6'.repeat(24),
  teamId: '7'.repeat(24),
  sessionId: 'bot',
} as PreviewToolContext
const bot = { teamId: ctx.teamId, userId: ctx.userId, sessionId: 'bot' }
const png = Buffer.from('png')
const spies: { mockRestore: () => void }[] = []
const enabled = config.mexericaBotStorage.enabled

afterEach(() => {
  for (const spy of spies.splice(0)) spy.mockRestore()
  config.mexericaBotStorage.enabled = enabled
})

/** A transfer store that takes the PUT with `status` and finishes as `finished`. */
function store(status: number, finished = 'ready') {
  const create = spyOn(transfers, 'createTransfer').mockResolvedValue({
    groupId: 'g1',
    files: [{ uploadUrl: 'https://store.invalid/put' }],
  } as never)
  const finalize = spyOn(transfers, 'finalizeTransfer').mockResolvedValue({
    status: finished,
  } as never)
  const put = spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status }))

  spies.push(create, finalize, put)

  return { create, finalize }
}

function keeping(save: ImageFiles['save']) {
  config.mexericaBotStorage.enabled = true
  spies.push(spyOn(images, 'botImageFiles').mockReturnValue({ save } as ImageFiles))
}

describe('sending a drawn screen', () => {
  test('answers the group, under the label the apps draw inline', async () => {
    const { create } = store(200)

    expect(await shareScreen(ctx, 'tela-01.png', png)).toBe('g1')
    expect(create.mock.calls[0]![1]).toBe('download')
    expect(create.mock.calls[0]![3]).toBe('Reply image')
  })

  test('throws when the store refuses the upload, and never finishes it', async () => {
    const { finalize } = store(403)

    await expect(shareScreen(ctx, 'tela-01.png', png)).rejects.toThrow('HTTP 403')
    expect(finalize).not.toHaveBeenCalled()
  })

  test('throws when the store does not end up with the file', async () => {
    store(200, 'failed')

    await expect(shareScreen(ctx, 'tela-01.png', png)).rejects.toThrow('upload incomplete')
  })
})

describe('keeping a drawn screen', () => {
  test('with the files off, writes nothing', async () => {
    const files = spyOn(images, 'botImageFiles')

    spies.push(files)
    config.mexericaBotStorage.enabled = false

    expect(await keepScreen(bot, 'tela-01.png', png)).toBe('off')
    expect(files).not.toHaveBeenCalled()
  })

  test('tells no room apart from a store that failed', async () => {
    keeping(() => Promise.resolve('no_space'))
    expect(await keepScreen(bot, 'tela-01.png', png)).toBe('no_space')

    keeping(() => Promise.reject(new Error('down')))
    expect(await keepScreen(bot, 'tela-01.png', png)).toBe('failed')

    keeping(() => Promise.resolve({ id: 'f', name: 'tela-01.png', type: 'image/png' }))
    expect(await keepScreen(bot, 'tela-01.png', png)).toBe('saved')
  })
})
