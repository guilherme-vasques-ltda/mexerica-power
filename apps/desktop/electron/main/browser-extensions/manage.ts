// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// One manager per Electron session. Packages, pins and update approvals belong to its profile.
import { readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'

import { BrowserWindow, session } from 'electron'

import { brandText } from '../../../src/mexerica/brand.ts'
import { showAppDialog } from '../../app-dialog.ts'
import { isAuxiliaryWindow } from '../mexerica/auxiliary-windows.ts'

import { logError } from './log.ts'
import {
  checkInstalled,
  compareVersions,
  downloadExtension,
  installedVersions,
  isExtensionId,
  latestVersion,
  pruneVersions,
  writeExtension,
} from './store.ts'
import { access, addedAccess, extensionName, installWarnings } from './warnings.ts'

import type { ExtensionManifest } from './warnings.ts'

export const BROWSER_PARTITION = 'persist:browser'
export const browserSession = () => session.fromPartition(BROWSER_PARTITION)

type Inactive = { name: string; version: string; sites: string[]; error: string | null }

/** Only the app's own windows receive a request to reload their toolbar. */
export function notifyChanged() {
  for (const { webContents } of BrowserWindow.getAllWindows())
    if (!webContents.isDestroyed() && webContents.session === session.defaultSession)
      webContents.send('browser-extensions:changed')
}

/** A main-owned question that a page or renderer cannot answer. */
export function confirm(
  title: string,
  message: string,
  lines: string[],
  confirmLabel: string,
  signal: AbortSignal,
) {
  const open = [BrowserWindow.getFocusedWindow(), ...BrowserWindow.getAllWindows()]

  return showAppDialog(
    open.find((win) => win && !isAuxiliaryWindow(win)) ?? null,
    {
      title,
      message,
      detail: lines.map((line) => (line.endsWith(':') ? line : `• ${line}`)).join('\n'),
      confirmLabel,
    },
    signal,
  )
}

async function installedManifest(root: string, id: string, version: string) {
  const record = JSON.parse(await readFile(path.join(root, id, `${version}.json`), 'utf8')) as {
    manifest: string
  }

  return JSON.parse(Buffer.from(record.manifest, 'base64').toString('utf8')) as ExtensionManifest
}

export function createExtensionManager(
  browser: Electron.Session,
  root: string,
  signal: AbortSignal,
) {
  const { extensions } = browser
  const inactive = new Map<string, Inactive>()
  const pinned = new Set<string>()
  const declinedUpdates = new Set<string>()
  const pinsFile = path.join(root, 'pinned.json')
  const disabledFile = (id: string) => path.join(root, id, 'disabled')
  // Serialize writes with updates and teardown so a delayed download can't resurrect a removal.
  let pending = Promise.resolve()

  function run<T>(work: () => Promise<T>) {
    const result = pending.then(() => {
      signal.throwIfAborted()

      return work()
    })

    pending = result.then(
      () => {},
      () => {},
    )

    return result
  }

  async function setPinned(id: string, pin: boolean) {
    if (pin && !extensions.getExtension(id)) throw new Error('Extension unavailable')
    if (pin) pinned.add(id)
    else pinned.delete(id)
    await writeFile(pinsFile, JSON.stringify([...pinned])).catch(() => {
      // Pins are a preference; the toolbar still shows the change until restart.
    })
    notifyChanged()
  }

  async function load(id: string, versions: string[]) {
    let error = ''

    for (const version of versions) {
      try {
        const dir = await checkInstalled(root, id, version)

        signal.throwIfAborted()
        await extensions.loadExtension(dir)
        await pruneVersions(root, id, version).catch((caught: unknown) =>
          logError('cleanup:', caught),
        )
        inactive.delete(id)

        return
      } catch (caught) {
        signal.throwIfAborted()
        error = caught instanceof Error ? caught.message : String(caught)
      }
    }
    throw new Error(error || 'No installed extension')
  }

  async function loadInstalled() {
    const saved = await readFile(pinsFile, 'utf8')
      .then((text) => (JSON.parse(text) as unknown[]).filter(isExtensionId))
      .catch((): string[] => [])

    for (const id of saved) pinned.add(id)
    for (const [id, versions] of await installedVersions(root)) {
      const version = versions[0]
      const manifest = await installedManifest(root, id, version).catch(() => null)
      const details = {
        name: manifest?.name ?? id,
        sites: [...access(manifest ?? {}).hosts],
        version,
      }

      try {
        // An unreadable disable marker must never enable a previously disabled extension.
        const name = await readFile(disabledFile(id), 'utf8').catch(
          (error: NodeJS.ErrnoException) => {
            if (error.code === 'ENOENT') return null
            throw error
          },
        )

        if (name === null) await load(id, versions)
        else inactive.set(id, { ...details, name, error: null })
      } catch (caught) {
        signal.throwIfAborted()
        const error = caught instanceof Error ? caught.message : String(caught)

        logError(`${id} not loaded:`, error)
        inactive.set(id, { ...details, error })
      }
    }
  }

  async function setEnabled(id: string, enable: boolean) {
    const current = extensions.getExtension(id)

    if (enable && inactive.has(id)) {
      const versions = await installedVersions(root)

      await load(id, versions.get(id) ?? [])
      try {
        await rm(disabledFile(id), { force: true })
      } catch (error) {
        extensions.removeExtension(id)
        throw error
      }
    } else if (!enable && current) {
      await writeFile(disabledFile(id), current.name)
      extensions.removeExtension(id)
      inactive.set(id, {
        name: current.name,
        version: current.version,
        sites: [...access(current.manifest as ExtensionManifest).hosts],
        error: null,
      })
    }
    notifyChanged()
  }

  async function install(id: string): Promise<boolean> {
    if (extensions.getExtension(id)) return true
    if (inactive.has(id)) return false
    const download = await downloadExtension(id, signal)
    const allowed = await confirm(
      'Add extension',
      `Add "${extensionName(download.manifest, download.files)}"?`,
      ['It can:', ...installWarnings(download.manifest)],
      'Add extension',
      signal,
    )

    if (!allowed) return false
    signal.throwIfAborted()
    await writeExtension(root, download)
    try {
      await load(id, [download.version])
    } catch (error) {
      await pruneVersions(root, id)
      throw error
    }
    notifyChanged()

    return true
  }

  async function remove(id: string): Promise<boolean> {
    const name = extensions.getExtension(id)?.name ?? inactive.get(id)?.name

    if (!name) return false
    const allowed = await confirm(
      'Remove extension',
      `Remove "${name}"?`,
      [brandText('The extension and its data in the Nuphos browser are deleted.')],
      'Remove',
      signal,
    )

    if (!allowed) return false
    signal.throwIfAborted()
    if (extensions.getExtension(id)) extensions.removeExtension(id)
    await pruneVersions(root, id)
    inactive.delete(id)
    await setPinned(id, false)

    return true
  }

  /** Stage updates for next launch; expanded permissions always require confirmation. */
  async function checkForUpdates() {
    for (const extension of extensions.getAllExtensions()) {
      try {
        const latest = await latestVersion(extension.id, extension.version, signal)

        if (!latest || compareVersions(latest, extension.version) <= 0) continue
        if (declinedUpdates.has(`${extension.id}@${latest}`)) continue
        const download = await downloadExtension(extension.id, signal)

        if (compareVersions(download.version, extension.version) <= 0) continue
        const added = addedAccess(extension.manifest as ExtensionManifest, download.manifest)
        const allowed =
          added.length === 0 ||
          (await confirm(
            'Extension update',
            `"${extension.name}" wants more access`,
            ['The update can also:', ...added],
            'Update',
            signal,
          ))

        signal.throwIfAborted()
        if (allowed) await writeExtension(root, download)
        else declinedUpdates.add(`${extension.id}@${download.version}`)
      } catch (error) {
        if (signal.aborted) return
        logError(`update of ${extension.id} failed:`, error)
      }
    }
  }

  return {
    inactive,
    pinned,
    setPinned: (id: string, pin: boolean) => run(() => setPinned(id, pin)),
    setEnabled: (id: string, enable: boolean) => run(() => setEnabled(id, enable)),
    install: (id: string) => run(() => install(id)),
    remove: (id: string) => run(() => remove(id)),
    loadInstalled: () => run(loadInstalled),
    checkForUpdates: () => run(checkForUpdates),
    drained: () => pending,
  }
}
