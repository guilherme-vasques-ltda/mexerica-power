// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
type Selection =
  | { kind: 'design'; designId: string; pageId: string; selectedFrameIds: string[] }
  | { kind: 'map'; diagramId: string; viewId: string; nodeId?: string }

let active: { teamId: string; selection: Selection } | undefined

/** Tabs stay mounted. Only the active tab registers, and stale cleanup can't clear another tab. */
export function registerCanvas(teamId: string, selection: Selection) {
  const entry = { teamId, selection }

  active = entry

  return () => {
    if (active === entry) active = undefined
  }
}

export function canvasAtSend(teamId?: string | null) {
  if (!active || active.teamId !== teamId) return
  const raw = JSON.stringify(active.selection)

  // Do not truncate a selection and accidentally ask the agent to edit a subset.
  return raw.length <= 6000 && /^[\x20-\x7e]+$/.test(raw) ? raw : undefined
}
