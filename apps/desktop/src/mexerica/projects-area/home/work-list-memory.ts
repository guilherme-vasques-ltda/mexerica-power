import { createContext, useContext } from 'react'

import type { WorkGroup } from './work'

type Position = { top: number; anchor?: { ref: string; offset: number } }
type View = { only: WorkGroup | 'all'; readyOpen: boolean }
export type WorkListState = View & { position?: Position }

const initial: WorkListState = { only: 'all', readyOpen: false }

/** One in-memory store per signed-in account. Its contents never reach disk or the server. */
export function createWorkListMemory() {
  const teams = new Map<string, Map<string, WorkListState>>()
  const visible = new Map<string, Set<string>>()

  return {
    read(team: string, project: string) {
      return teams.get(team)?.get(project) ?? initial
    },
    write(team: string, project: string, patch: Partial<WorkListState>) {
      const allowed = visible.get(team)

      if (allowed && !allowed.has(project)) return
      const projects = teams.get(team) ?? new Map<string, WorkListState>()

      projects.set(project, { ...(projects.get(project) ?? initial), ...patch })
      teams.set(team, projects)
    },
    keepVisible(team: string, available: Set<string>) {
      const projects = teams.get(team)

      visible.set(team, available)
      for (const id of projects?.keys() ?? []) if (!available.has(id)) projects?.delete(id)
    },
  }
}

export const WorkListMemory = createContext<ReturnType<typeof createWorkListMemory> | null>(null)
export const useWorkListMemory = () => useContext(WorkListMemory)

function cards(view: HTMLElement) {
  return Array.from(view.querySelectorAll<HTMLElement>('[data-work-ref]'))
}

export function captureWorkPosition(view: HTMLElement): Position {
  const bounds = view.getBoundingClientRect()
  const first = cards(view).find((card) => {
    const { top, bottom } = card.getBoundingClientRect()

    return top < bounds.bottom && bottom > bounds.top
  })
  const ref = first?.dataset.workRef

  return {
    top: view.scrollTop,
    ...(ref && first
      ? { anchor: { ref, offset: first.getBoundingClientRect().top - bounds.top } }
      : {}),
  }
}

/** Wait for a missing anchor while more rows are loading. A settled list gets one bounded fallback. */
export function restoreWorkPosition(view: HTMLElement, position: Position, settled: boolean) {
  if (!view.clientHeight) return false
  const anchor = position.anchor
  const target = anchor && cards(view).find((card) => card.dataset.workRef === anchor.ref)
  const limit = Math.max(0, view.scrollHeight - view.clientHeight)

  if (!target && !settled) return false
  const top =
    target && anchor
      ? view.scrollTop +
        target.getBoundingClientRect().top -
        view.getBoundingClientRect().top -
        anchor.offset
      : position.top

  if (!settled && top > limit) return false
  view.scrollTop = Math.max(0, Math.min(top, limit))

  return true
}
