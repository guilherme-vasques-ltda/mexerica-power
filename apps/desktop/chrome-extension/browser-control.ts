import { CHROME_ERRORS } from '../src/mexerica/chrome-agent/contract.ts'

import { AgentTabs } from './agent-tabs.ts'
import { chrome } from './chrome-api.ts'
import { documentCommand, maintainBanner } from './document-control.ts'
import { allowedNavigation } from './navigation.ts'

import type {
  BrowserPolicy,
  ChromeCommand,
  ChromeReply,
} from '../src/mexerica/chrome-agent/contract.ts'
import type { AgentTab } from './agent-tabs.ts'
import type { Frame } from './chrome-api.ts'

export class BrowserControl {
  readonly tabs = new AgentTabs()
  private generation = 0
  private lease?: string
  private policy?: BrowserPolicy
  private last?: ChromeCommand
  private paused?: { tab: AgentTab; leaseId: string }
  private sequence = 0

  private readonly handBack: (leaseId: string, tab: string) => Promise<void>

  constructor(handBack: (leaseId: string, tab: string) => Promise<void>) {
    this.handBack = handBack
    chrome.tabs.onUpdated.addListener((id, _, actual) => {
      const owned = this.tabs.get(id)

      if (owned && !this.tabs.matches(owned, actual)) this.drop(id)
    })
    chrome.tabs.onDetached.addListener((id) => this.drop(id))
    chrome.tabs.onRemoved.addListener((id) => this.drop(id))
    chrome.tabs.onReplaced.addListener((_, id) => this.drop(id))
    chrome.permissions.onRemoved.addListener(() => this.release())
    const navigation = (frame: Frame) => {
      const tab = this.tabs.get(frame.tabId)

      if (tab) this.tabs.invalidate(tab)
    }
    const committed = (frame: Frame) => {
      navigation(frame)
      if (frame.frameId === 0) void this.committed(frame).catch(() => {})
    }

    chrome.webNavigation.onBeforeNavigate.addListener(navigation)
    chrome.webNavigation.onCommitted.addListener(committed)
    chrome.webNavigation.onHistoryStateUpdated.addListener(committed)
    chrome.webNavigation.onReferenceFragmentUpdated.addListener(committed)
  }

  private drop(id: number): void {
    this.tabs.drop(id)
  }

  private async committed(frame: Frame): Promise<void> {
    const tab = this.tabs.get(frame.tabId)
    const command = this.last
    const policy = this.policy
    const generation = this.generation

    if (!tab || !command || !policy || tab.paused) return
    const check = () => {
      if (this.generation !== generation || this.tabs.get(tab.id) !== tab || tab.paused)
        throw new Error('CANCELLED')
    }

    if (!(await allowedNavigation(policy, frame.url))) {
      check()
      this.drop(tab.id)

      return
    }
    const frames = (await chrome.webNavigation.getAllFrames({ tabId: tab.id })) ?? []

    check()
    await maintainBanner({ command, tab, policy, tabs: this.tabs, live: check }, frames)
  }

  async heartbeat(connectionLease: string | undefined): Promise<void> {
    if (this.lease && connectionLease !== this.lease) this.release()
    const command = this.last
    const policy = this.policy

    if (!command || !policy) return
    for (const tab of this.tabs.list(command)) {
      if (tab.paused) continue
      try {
        const generation = this.generation
        const check = () => {
          if (generation !== this.generation || tab.paused || this.tabs.get(tab.id) !== tab)
            throw new Error('CANCELLED')
        }
        const actual = await this.tabs.verify(tab)

        if (actual.pendingUrl || actual.status !== 'complete') continue
        const frames = (await chrome.webNavigation.getAllFrames({ tabId: tab.id })) ?? []

        await maintainBanner({ command, tab, policy, tabs: this.tabs, live: check }, frames)
      } catch {
        this.drop(tab.id)
      }
    }
  }

  release(resetSequence = false): void {
    this.generation++
    this.lease = undefined
    this.last = undefined
    this.policy = undefined
    this.paused = undefined
    if (resetSequence) this.sequence = 0
    this.tabs.release()
  }

  async returnToAgent(): Promise<void> {
    const paused = this.paused

    if (!paused) return
    await this.handBack(paused.leaseId, paused.tab.handle)
    if (this.paused !== paused || !this.last) return
    this.paused = undefined
    for (const tab of this.tabs.list(this.last)) {
      this.tabs.invalidate(tab)
      tab.paused = false
      tab.awaitingUser = false
    }
  }

  isPaused(): boolean {
    return Boolean(this.paused)
  }

  async execute(command: ChromeCommand, policy: BrowserPolicy): Promise<ChromeReply> {
    if (command.sequence <= this.sequence || command.deadline <= Date.now())
      return { ok: false, code: 'CANCELLED' }
    this.sequence = command.sequence
    if (this.lease !== command.leaseId) this.release()
    this.lease = command.leaseId
    this.last = command
    this.policy = policy
    const generation = this.generation
    const live = () => {
      if (generation !== this.generation || command.deadline <= Date.now())
        throw new Error('CANCELLED')
    }

    try {
      return await this.run(command, policy, live)
    } catch (error) {
      const code =
        error instanceof Error && CHROME_ERRORS.has(error.message) ? error.message : 'UNAVAILABLE'

      return { ok: false, code }
    }
  }

  private async run(
    command: ChromeCommand,
    policy: BrowserPolicy,
    live: () => void,
  ): Promise<ChromeReply> {
    if (command.tool === 'chrome_list_tabs') {
      const owned = this.tabs.list(command)
      const valid = await Promise.all(
        owned.map((tab) =>
          this.tabs.verify(tab).then(
            () => tab,
            () => undefined,
          ),
        ),
      )

      live()

      return {
        ok: true,
        data: valid
          .filter((tab) => tab !== undefined)
          .map((tab) => ({ tab: tab.handle, paused: tab.paused })),
      }
    }
    if (command.tool === 'chrome_stop') {
      this.release()

      return { ok: true }
    }
    if (command.tool === 'chrome_open') {
      if (!(await allowedNavigation(policy, command.arguments.url)))
        return { ok: false, code: 'ACCESS_DENIED' }
      const tab = await this.tabs.create(command, live)

      await this.navigate(tab, command.arguments.url, live)

      return { ok: true, data: { tab: tab.handle } }
    }
    const handle =
      'element' in command.arguments ? command.arguments.element.tab : command.arguments.tab
    const tab = await this.tabs.byHandle(command, handle)

    live()
    if (tab.awaitingUser && command.tool !== 'chrome_show' && command.tool !== 'chrome_close')
      return { ok: false, code: 'FOCUS_REQUIRED' }
    if (command.tool === 'chrome_navigate') {
      if (!(await allowedNavigation(policy, command.arguments.url)))
        return { ok: false, code: 'ACCESS_DENIED' }
      await this.navigate(tab, command.arguments.url, live)

      return { ok: true }
    }
    if (command.tool === 'chrome_close') {
      await chrome.tabs.remove(tab.id)
      this.drop(tab.id)

      return { ok: true }
    }
    if (command.tool === 'chrome_show') {
      for (const owned of this.tabs.list(command)) {
        owned.paused = true
        this.tabs.invalidate(owned)
      }
      this.paused = { tab, leaseId: command.leaseId }
      await chrome.tabs.update(tab.id, { active: true })
      live()
      await chrome.windows.update(tab.windowId, { focused: true })

      return { ok: true, data: { tab: tab.handle, paused: true } }
    }
    const frame =
      'element' in command.arguments ? command.arguments.element.frame : command.arguments.frame

    const result = await documentCommand({ command, tab, policy, tabs: this.tabs, live }, frame)

    if (!result.ok && result.code === 'SENSITIVE_FIELD') {
      tab.awaitingUser = true
      this.tabs.invalidate(tab)
    }

    return result
  }

  private async navigate(tab: AgentTab, url: string, live: () => void): Promise<void> {
    await this.tabs.verify(tab)
    live()
    this.tabs.invalidate(tab)
    await chrome.tabs.update(tab.id, { url })
  }
}
