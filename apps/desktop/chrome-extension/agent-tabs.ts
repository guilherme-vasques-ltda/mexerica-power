import { chrome } from './chrome-api.ts'

import type { ChromeCommand } from '../src/mexerica/chrome-agent/contract.ts'
import type { Frame, Sender, Tab } from './chrome-api.ts'

export type AgentFrame = { handle: string; document: string; raw: Frame }
export type AgentTab = {
  handle: string
  id: number
  windowId: number
  groupId: number
  session: string
  leaseId: string
  revision: number
  paused: boolean
  awaitingUser: boolean
  frames: Map<string, AgentFrame>
}

export class AgentTabs {
  private readonly owned = new Map<number, AgentTab>()
  private generation = 0

  async create(command: ChromeCommand<'chrome_open'>, live: () => void): Promise<AgentTab> {
    const generation = this.generation
    const window = await chrome.windows.getLastFocused({ windowTypes: ['normal'] })

    live()
    if (window.incognito || window.id === undefined) throw new Error('TAB_UNAVAILABLE')
    const group = this.list(command).find((tab) => tab.windowId === window.id)?.groupId
    const tab = await chrome.tabs.create({ active: false, windowId: window.id, url: 'about:blank' })

    live()
    if (tab.incognito || tab.id === undefined || tab.windowId !== window.id)
      throw new Error('TAB_UNAVAILABLE')
    const groupId = await chrome.tabs.group({
      tabIds: [tab.id],
      ...(group === undefined ? {} : { groupId: group }),
    })

    live()
    await chrome.tabGroups.update(groupId, { title: 'Mexerica • Agent', color: 'orange' })
    live()
    if (generation !== this.generation) throw new Error('CANCELLED')
    const record: AgentTab = {
      handle: crypto.randomUUID(),
      id: tab.id,
      windowId: tab.windowId,
      groupId,
      session: command.session,
      leaseId: command.leaseId,
      revision: 0,
      paused: false,
      awaitingUser: false,
      frames: new Map(),
    }

    this.owned.set(tab.id, record)

    return record
  }

  get(id: number | undefined): AgentTab | undefined {
    return id === undefined ? undefined : this.owned.get(id)
  }

  list(command: Pick<ChromeCommand, 'session' | 'leaseId'>): AgentTab[] {
    return [...this.owned.values()].filter(
      (tab) => tab.session === command.session && tab.leaseId === command.leaseId,
    )
  }

  matches(tab: AgentTab, actual: Tab): boolean {
    return (
      actual.id === tab.id &&
      !actual.incognito &&
      actual.groupId === tab.groupId &&
      actual.windowId === tab.windowId &&
      this.owned.get(tab.id) === tab
    )
  }

  async verify(tab: AgentTab): Promise<Tab> {
    const actual = await chrome.tabs.get(tab.id)

    if (this.matches(tab, actual)) return actual
    this.drop(tab.id)

    throw new Error('TAB_UNAVAILABLE')
  }

  async byHandle(command: ChromeCommand, handle: string): Promise<AgentTab> {
    const own = this.list(command).find((tab) => tab.handle === handle)

    if (!own || own.paused) throw new Error('TAB_UNAVAILABLE')
    await this.verify(own)

    return own
  }

  currentSender(sender: Sender): AgentTab | undefined {
    const tab = this.get(sender.tab?.id)
    const frame =
      tab &&
      [...tab.frames.values()].find(
        (item) => item.raw.frameId === sender.frameId && item.raw.documentId === sender.documentId,
      )

    return frame && sender.tab && this.matches(tab, sender.tab) ? tab : undefined
  }

  remember(tab: AgentTab, raw: Frame): AgentFrame {
    const known = tab.frames.get(raw.documentId)

    if (known) return known
    const frame = { handle: crypto.randomUUID(), document: crypto.randomUUID(), raw }

    tab.frames.set(raw.documentId, frame)

    return frame
  }

  invalidate(tab: AgentTab): void {
    tab.revision++
    for (const { raw } of tab.frames.values())
      void chrome.tabs
        .sendMessage(tab.id, { type: 'release' }, { documentId: raw.documentId })
        .catch(() => {})
    tab.frames.clear()
  }

  drop(id: number): void {
    const tab = this.owned.get(id)

    if (tab) this.invalidate(tab)
    this.owned.delete(id)
  }

  release(): void {
    this.generation++
    for (const id of this.owned.keys()) this.drop(id)
  }
}
