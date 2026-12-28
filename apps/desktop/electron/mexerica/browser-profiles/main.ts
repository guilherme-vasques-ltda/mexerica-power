import path from 'node:path'
import { app, BrowserWindow, ipcMain, session, webContents } from 'electron'
import { showAppDialog } from '../../app-dialog.ts'
import { signedIn, stillCurrent } from '../../account-request.ts'
import {
  initBrowserExtensions,
  initProfileExtensions,
  removeProfileExtensions,
} from '../../main/browser-extensions/host.ts'
import { logError } from '../../main/browser-extensions/log.ts'
import { t } from '../../main/i18n.ts'
import { protectBrowser } from '../../main/webview-guard.ts'
import { isWorkspaceHost } from '../../main/windows.ts'
import { bindProfiles, liveRequest, profileSessions } from './bridge.ts'
import { Catalog, partitionOf, scopeKey } from './catalog.ts'
import { botGrant, downloadAllowed } from './access.ts'
import { permitOnce } from './permissions.ts'
import type {
  BrowserLiveRequest,
  BrowserProfile,
  ProfileRequest,
  ProfileResult,
} from '../../../shared/mexerica/browser-profiles.ts'
import type { IpcMainInvokeEvent, WebContents, Session } from 'electron'

function display({ id, name, kind }: BrowserProfile): BrowserProfile {
  if (!name)
    switch (kind) {
      case 'legacy':
        name = t('Previous browser')
        break
      case 'temporary':
        name = t('Temporary')
        break
      case 'bot':
        name = t('Bot') + ' · ' + id.slice(0, 5)
        break
      case 'work':
      case 'personal':
        name = t('Personal')
    }

  return { id, name, kind }
}
const enabled = new WeakMap<WebContents, Map<string, { browser: Session; signal: AbortSignal }>>()

export function resolvePartition(host: WebContents, partition: string) {
  const lease = enabled.get(host)?.get(partition)

  return lease && !lease.signal.aborted ? lease.browser : undefined
}

const pages = (browser: Session) =>
  webContents.getAllWebContents().filter((w) => w.session === browser && !w.isDestroyed())
const removing = new Set<string>()
const extensions = new WeakMap<Session, Promise<void>>()

function check(event: IpcMainInvokeEvent) {
  if (event.senderFrame !== event.sender.mainFrame || !isWorkspaceHost(event.sender))
    throw new Error('Open the workspace')
}
function authorize(host: WebContents, browser: Session, partition: string, signal: AbortSignal) {
  const leases = enabled.get(host) ?? new Map()

  enabled.set(host, leases)
  if (leases.get(partition)?.signal === signal) return
  leases.set(partition, { browser, signal })
  signal.addEventListener(
    'abort',
    () => {
      leases.delete(partition)
      for (const page of pages(browser))
        if (page.getType() === 'webview' || page.getType() === 'window') page.close()
    },
    { once: true },
  )
}

async function confirm(host: WebContents, title: string, detail: string, button: string) {
  const win = BrowserWindow.fromWebContents(host)

  if (!win || win.isDestroyed() || !win.isVisible()) return false

  return showAppDialog(win, {
    title: t('Browser profiles'),
    message: title,
    detail,
    confirmLabel: button,
  })
}

export function startProfiles() {
  let saved: Catalog | undefined
  const load = () => {
    saved ??= new Catalog(path.join(app.getPath('userData'), 'browser-profiles.json'))

    return saved
  }
  const temporary = new Map<Session, { owner: string; id: string }>()

  app.on('web-contents-created', (_event, page) => {
    const browser = page.session
    const profile = temporary.get(browser)

    if (!profile) return
    page.once('destroyed', () => {
      setImmediate(() => {
        if (!temporary.has(browser) || pages(browser).length) return
        temporary.delete(browser)
        load().remove(profile.owner, profile.id)
        void browser.clearData().catch(() => logError('Temporary browser cleanup failed'))
      })
    })
  })
  function prepare(owner: string, p: BrowserProfile) {
    if (removing.has(p.id)) throw new Error('Profile unavailable')
    const partition = partitionOf(p)
    const browser = session.fromPartition(partition)

    profileSessions.add(browser)
    protectBrowser(browser, (item, page) => downloadAllowed(browser, item, page))
    if (p.kind === 'temporary') temporary.set(browser, { owner, id: p.id })

    return browser
  }

  bindProfiles({
    async agent(host, team, conversation, bot) {
      const account = await signedIn()

      if (!account.userId || !team || !conversation || !isWorkspaceHost(host))
        throw new Error('No browser owner')
      const owner = scopeKey(account.api, account.userId, team)
      const row = load().agent(owner, scopeKey(bot ? 'bot' : 'conversation', bot || conversation))
      const browser = prepare(owner, row)

      authorize(host, browser, partitionOf(row), account.signal)
      const active = () => !account.signal.aborted && !removing.has(row.id)
      const profile = display(row)

      return {
        browser,
        profile,
        active,
        clicks: load().clicks(owner, row.id),
        grant: botGrant(host, browser, profile.name, active),
      }
    },
    approve: (host, profile, origin, description) =>
      confirm(host, t('Allow once'), [profile, origin, description].join('\n'), t('Allow once')),
  })
  ipcMain.handle('browser:live', (event, req: BrowserLiveRequest) => {
    check(event)

    return liveRequest(event.sender, req)
  })
  ipcMain.handle('browser:profile', async (event, req: ProfileRequest): Promise<ProfileResult> => {
    check(event)
    const host = event.sender
    const account = await signedIn()

    if (!account.userId || req.user !== account.userId || !req.team)
      throw new Error('No browser owner')
    const owner = scopeKey(account.api, account.userId, req.team)
    const catalog = load()
    const personal = catalog.personal(owner)
    let row = req.id ? catalog.get(owner, req.id) : personal

    if (row.kind === 'bot' && !['remove', 'clear', 'rename', 'list'].includes(req.action))
      throw new Error('Private Bot profile')
    if (req.action === 'create') row = catalog.create(owner, 'work', req.name)
    if (req.action === 'temporary') row = catalog.create(owner, 'temporary')
    if (req.action === 'rename') row = catalog.rename(owner, row.id, req.name)
    if (req.action === 'legacy') {
      if (
        !(await confirm(
          host,
          t('Previous browser'),
          t('Use the previous browser data only with this account and team?'),
          t('Continue'),
        ))
      )
        throw new Error('Cancelled')
      stillCurrent(account)
      row = catalog.create(owner, 'legacy')
    }
    const browser = prepare(owner, row)

    if (req.action === 'permit' || req.action === 'forget') {
      const guest = webContents.fromId(req.guest)
      const matches = () =>
        guest &&
        !guest.isDestroyed() &&
        guest.hostWebContents === host &&
        guest.session === browser &&
        new URL(guest.getURL()).origin === req.origin

      if (!guest || !matches()) throw new Error('Page changed')
      if (req.action === 'permit') permitOnce(guest, req.origin, req.permission)
      else if (
        await confirm(
          host,
          t('Forget site'),
          display(row).name +
            ' · ' +
            req.origin +
            '\n' +
            t('Cookies on related subdomains may also be deleted.'),
          t('Delete'),
        )
      ) {
        stillCurrent(account)
        if (!matches()) throw new Error('Page changed')
        permitOnce(guest, req.origin, null)
        await browser.clearData({
          origins: [req.origin],
          originMatchingMode: 'origin-in-all-contexts',
        })
        if (matches()) guest.reload()
      }
    }
    if (req.action === 'clear') await browser.clearCache()
    if (req.action === 'remove') {
      if (!['work', 'bot'].includes(row.kind)) throw new Error('Default profile')
      if (
        await confirm(
          host,
          t('Delete profile'),
          display(row).name + '\n' + t('Delete all local data for this profile?'),
          t('Delete'),
        )
      ) {
        stillCurrent(account)
        if (
          pages(browser).some((w) => w.getType() === 'webview' || w.getType() === 'window') ||
          removing.has(row.id)
        )
          throw new Error('Close profile tabs first')
        removing.add(row.id)
        const id = row.id

        try {
          await removeProfileExtensions(browser)
          await browser.clearData()
          catalog.remove(owner, id)
        } finally {
          removing.delete(id)
        }
      }
    }
    if (req.action === 'resolve') {
      if (row.kind === 'legacy')
        await initBrowserExtensions().catch((err: unknown) =>
          logError('Legacy extensions unavailable', err),
        )
      if (row.kind === 'work' || row.kind === 'personal') {
        let pending = extensions.get(browser)

        if (!pending) {
          pending = initProfileExtensions(browser, row.id).catch((error: unknown) =>
            logError('Profile extensions unavailable', error),
          )
          extensions.set(browser, pending)
        }
        await pending
      }
      stillCurrent(account)
      catalog.get(owner, row.id)
      authorize(host, browser, partitionOf(row), account.signal)
    }
    stillCurrent(account)

    return {
      profiles: catalog.list(owner).map(display),
      current: display(row),
      partition: req.action === 'resolve' ? partitionOf(row) : '',
      canClaim: catalog.available(),
    }
  })
}
