import { isRecord } from '../src/mexerica/chrome-agent/arguments.ts'

import { chrome } from './chrome-api.ts'
import { allowedFrame } from './navigation.ts'

import type {
  BrowserPolicy,
  ChromeCommand,
  ChromeReply,
} from '../src/mexerica/chrome-agent/contract.ts'
import type { AgentFrame, AgentTab, AgentTabs } from './agent-tabs.ts'
import type { Frame } from './chrome-api.ts'
import type { DocumentMessage } from './content.ts'

type Context = {
  command: ChromeCommand
  tab: AgentTab
  policy: BrowserPolicy
  tabs: AgentTabs
  live: () => void
}

const isOk = (raw: unknown): boolean => isRecord(raw) && raw.ok === true

async function control(ctx: Context, frame: Frame): Promise<AgentFrame> {
  const { tab, command, live, tabs } = ctx
  const known = tabs.remember(tab, frame)
  const target = documentTarget(tab, known, frame.url)

  live()
  const send = async () =>
    (await chrome.tabs
      .sendMessage(
        tab.id,
        {
          type: 'control',
          target,
          banner: frame.frameId === 0,
        } satisfies DocumentMessage,
        { documentId: frame.documentId },
      )
      .catch(() => undefined)) as unknown
  let response = await send()

  live()
  if (response === undefined) {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id, documentIds: [frame.documentId] },
      files: ['content.js'],
      world: 'ISOLATED',
    })
    live()
    response = await send()
  }
  if (!isOk(response) || command.leaseId !== tab.leaseId) throw new Error('DOCUMENT_UNAVAILABLE')

  return known
}

function documentTarget(tab: AgentTab, known: AgentFrame, url: string) {
  return {
    tab: tab.handle,
    frame: known.handle,
    document: known.document,
    revision: tab.revision,
    leaseId: tab.leaseId,
    url,
  }
}

export async function maintainBanner(ctx: Context, frames: Frame[]): Promise<void> {
  const top = frames.find((frame) => frame.frameId === 0)

  if (!top || !(await allowedFrame(ctx.policy, frames, top, ctx.command.tool)))
    throw new Error('DOCUMENT_UNAVAILABLE')
  await control(ctx, top)
}

export async function documentCommand(ctx: Context, handle?: string): Promise<ChromeReply> {
  const { tab, command, policy, tabs, live } = ctx
  const revision = tab.revision
  const actual = await tabs.verify(tab)

  if (actual.status !== 'complete' || actual.pendingUrl) throw new Error('DOCUMENT_UNAVAILABLE')
  const frames = (await chrome.webNavigation.getAllFrames({ tabId: tab.id })) ?? []
  const frame = frames.find((item) =>
    handle ? tab.frames.get(item.documentId)?.handle === handle : item.frameId === 0,
  )

  if (!frame || !(await allowedFrame(policy, frames, frame, command.tool)))
    throw new Error('FRAME_UNAVAILABLE')
  await maintainBanner(ctx, frames)
  const known = frame.frameId === 0 ? tabs.remember(tab, frame) : await control(ctx, frame)

  await tabs.verify(tab)
  live()
  if (tab.revision !== revision) throw new Error('DOCUMENT_UNAVAILABLE')
  const result = (await chrome.tabs.sendMessage(
    tab.id,
    {
      type: 'document',
      target: documentTarget(tab, known, frame.url),
      command,
    } satisfies DocumentMessage,
    { documentId: frame.documentId },
  )) as unknown

  live()
  if (tab.revision !== revision || !isRecord(result)) throw new Error('DOCUMENT_UNAVAILABLE')
  if (result.ok !== true)
    return { ok: false, code: typeof result.code === 'string' ? result.code : 'ACCESS_DENIED' }
  if (command.tool !== 'chrome_read') return { ok: true }
  const offered = await Promise.all(
    frames.map(async (candidate) => {
      if (candidate.frameId === 0) return undefined

      return (await allowedFrame(policy, frames, candidate, command.tool))
        ? { frame: tabs.remember(tab, candidate).handle, origin: new URL(candidate.url).origin }
        : { unavailable: true }
    }),
  )

  live()
  if (tab.revision !== revision) throw new Error('DOCUMENT_UNAVAILABLE')

  return { ok: true, data: { elements: result.data, frames: offered.filter(Boolean) } }
}
