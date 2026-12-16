// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { onPageGone } from '../page-owner.ts'

import type { WebContents } from 'electron'

type Watch = { page: WebContents; teamId: string; timer?: NodeJS.Timeout }
const scopes = new Map<string, Set<Watch>>()

export function watchProjectCommands(
  page: WebContents,
  scope: string,
  teamId: string,
  signal: AbortSignal,
) {
  signal.throwIfAborted()
  const watches = scopes.get(scope) ?? new Set<Watch>()

  if ([...watches].some((watch) => watch.page === page)) return
  const watch = { page, teamId } as Watch
  const remove = () => {
    clearTimeout(watch.timer)
    watches.delete(watch)
    if (!watches.size) scopes.delete(scope)
    signal.removeEventListener('abort', remove)
    release()
  }
  const release = onPageGone(page, remove)

  watches.add(watch)
  scopes.set(scope, watches)
  signal.addEventListener('abort', remove, { once: true })
}

export function projectCommandsChanged(scope: string) {
  for (const watch of scopes.get(scope) ?? []) {
    if (watch.timer || watch.page.isDestroyed()) continue
    watch.timer = setTimeout(() => {
      watch.timer = undefined
      if (!watch.page.isDestroyed()) watch.page.send('project-commands:event', watch.teamId)
    }, 75)
    watch.timer.unref()
  }
}
