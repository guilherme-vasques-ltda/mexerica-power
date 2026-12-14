import { randomUUID } from 'node:crypto'
import { lstatSync, realpathSync } from 'node:fs'
import path from 'node:path'
import { isDeepStrictEqual } from 'node:util'

import { scopeOf } from './profile.ts'
import { scopeParts, withWorkspaceScope } from './workspace-read-scope.ts'

import type { Identity } from './profile.ts'

export type WorkspaceTarget = { teamId: string; sessionId: string; runtimeId: string }
type Link = { root: string; folder: string; version: 1 | 2 | 3 | 4; inode: bigint; device: bigint }
type ScreenLink = { version: 5; folder: string; root: '' }
const unavailable = () => new Error('Workspace unavailable.')
const id = /^[\w-]{1,200}$/u
const instancePattern = /^engine-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u

export function workspaceLinks(appRoot: string, current: () => Identity | null) {
  const links = new Map<string, Link | ScreenLink>()
  const pending = new Map<string, string>()

  function key({ teamId, sessionId, runtimeId }: WorkspaceTarget) {
    const identity = current()

    if (!identity || !id.test(teamId) || !id.test(sessionId) || !id.test(runtimeId))
      throw unavailable()
    const prefix = `local_${identity.owner}_${identity.device}_mexerica-engine_`

    if (!runtimeId.startsWith(prefix) || !instancePattern.test(runtimeId.slice(prefix.length)))
      throw unavailable()

    return JSON.stringify([scopeOf(identity), teamId, sessionId, runtimeId])
  }

  function matches(link: Link | ScreenLink) {
    if (link.version === 5) return true
    try {
      const stat = lstatSync(link.root, { bigint: true })

      return (
        stat.isDirectory() &&
        stat.ino === link.inode &&
        stat.dev === link.device &&
        realpathSync(link.root) === link.root
      )
    } catch {
      return false
    }
  }

  function clear(target: WorkspaceTarget) {
    const address = key(target)

    pending.delete(address)
    links.delete(address)
  }

  async function prepare(target: WorkspaceTarget, root: string, version: 1 | 2 | 3 | 4 | 5) {
    const address = key(target)

    if (version === 5) {
      if (root !== '') throw unavailable()
      const folder = randomUUID()

      pending.set(address, folder)

      return prepared(target, address, { version, folder, root: '' })
    }
    const app = realpathSync(appRoot)

    if (
      (version !== 1 && version !== 2 && version !== 3 && version !== 4) ||
      realpathSync(root) !== root ||
      app === root ||
      app.startsWith(root + path.sep) ||
      root.startsWith(app + path.sep)
    )
      throw unavailable()
    const folder = randomUUID()

    pending.set(address, folder)
    scopeParts(root, true)
    const stat =
      process.platform === 'darwin'
        ? lstatSync(root, { bigint: true })
        : await withWorkspaceScope(root, [], (node) => Promise.resolve(node.stat))

    if (!stat.isDirectory() || stat.uid !== BigInt(process.getuid?.() ?? -1)) throw unavailable()

    return prepared(target, address, { root, folder, version, inode: stat.ino, device: stat.dev })
  }

  function prepared(target: WorkspaceTarget, address: string, link: Link | ScreenLink) {
    const { folder, version } = link

    return {
      folder,
      commit(response: unknown) {
        if (pending.get(address) !== folder) throw unavailable()
        pending.delete(address)
        if (
          address !== key(target) ||
          !matches(link) ||
          !isDeepStrictEqual(response, { folder, version })
        )
          throw unavailable()
        links.set(address, link)
      },
    }
  }

  function resolve(instance: string, teamId: string, sessionId: string) {
    const identity = current()

    if (!identity || !instancePattern.test(instance)) return
    const runtimeId = `local_${identity.owner}_${identity.device}_mexerica-engine_${instance}`
    const address = key({ teamId, sessionId, runtimeId })
    const link = links.get(address)

    if (!link || !matches(link)) {
      links.delete(address)

      return
    }

    return { root: link.root, folder: link.folder, version: link.version }
  }

  return {
    prepare,
    resolve,
    clear,
    reset() {
      links.clear()
      pending.clear()
    },
  }
}
