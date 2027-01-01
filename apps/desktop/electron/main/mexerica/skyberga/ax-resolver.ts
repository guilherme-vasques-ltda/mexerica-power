// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint max-lines: ["error", 322] -- The fixed lock (MEP-1220) is read here, on the raw node, before redaction. */
import { createHash } from 'node:crypto'
import { isOverlayTarget } from '../../../../../../packages/skyberga/src/v1.3.ts'
import type {
  Action,
  OverlayTarget,
  Risk,
  SkybergaGrant,
} from '../../../../../../packages/skyberga/src/v1.3.ts'
import {
  exportAxLabel,
  exportAxNode,
  choiceDoubt,
  isExportableRole,
  redactAxLabel,
  standsIn,
} from './decision-client.ts'
import type { DecisionAnswer, DecisionFailure, DecisionQuery } from './decision-client.ts'
import { axLocks } from './confirm-policy.ts'
import { controlIdentityOf } from './control-identity.ts'
import type { ControlIdentity } from './control-identity.ts'
import { AX_GEOMETRY_TTL_MS } from './geometry.ts'
import { nthOf, numberedRequests } from './numbered.ts'
import { favoriteFolder, foldedItems, namedAlike, nameless, norm } from './named-alike.ts'
import type { WindowsPagePresentation } from './windows-ax.ts'

type Bounds = OverlayTarget['bounds']
type Node = {
  index: number
  parent_index: number | null
  depth: number
  role: string
  label?: string
  title?: string
  description?: string
  text?: string
  automation_id?: string
  /** Whether an option is chosen, when it says so. */
  on?: boolean
  enabled?: boolean
  frame?: Bounds
  element_token?: string
}
/** Structured output from get_window_state, with display metadata supplied by the main process. */
export type AxSnapshot = WindowsPagePresentation & {
  snapshot_id: string
  pid: number
  window_id: number
  frontmost: boolean
  observedAt: number
  surfaceIdentity: string
  windowFrame: Bounds
  displayId: string
  scale: number
  appName: string
  windowTitle: string
  site?: string | null
  bundleId?: string
  /** `started/helper:number`: when the app started and the helper's number for the tab in front. */
  tab?: string
  numbers?: string
  /** The driver stopped before the end: of a whole read, or only of a short one (`start`). */
  cut?: true | 'start'
  nodes: readonly Node[]
}
export type AxTarget = ReturnType<ReturnType<typeof axLocks>> & {
  target: OverlayTarget
  identity: string
  controlIdentity: ControlIdentity
  token: string
  geometryExpiresAt: number
  /** Where a drag ends. */
  drop?: AxTarget
}
export type AxQuery = {
  grant: SkybergaGrant
  requestId: string
  action: Action
  floor: Risk
  role: string
  label: string
}
type Decide = (query: DecisionQuery, signal: AbortSignal) => Promise<DecisionAnswer>
type Resolution =
  | { target: AxTarget; risk: Risk }
  | { error: 'target_changed' | 'policy_denied' | 'consent_required' }
  | { error: 'target_ambiguous' | 'target_not_found' }
  | { decisionFailure: DecisionFailure }
const bounds = (value: Bounds | undefined): value is Bounds =>
  !!value &&
  [value.x, value.y, value.width, value.height].every(Number.isFinite) &&
  value.width > 0 &&
  value.height > 0
const relative = (frame: Bounds, window: Bounds): Bounds => ({
  ...frame,
  x: frame.x - window.x,
  y: frame.y - window.y,
})
const contains = ({ x, y, width, height }: Bounds, p: { x: number; y: number }) =>
  p.x >= x && p.y >= y && p.x < x + width && p.y < y + height
const localRole = (role: string) =>
  /^AX[A-Za-z]{1,48}$/.test(role) && !/^AX(?:SecureTextField|Document|WebArea|Unknown)$/.test(role)
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')

export const hasSurfaceIdentity = (identity: unknown): identity is string =>
  typeof identity === 'string' && identity.trim().length > 0

function members(snapshot: AxSnapshot): { node: Node; ax: AxTarget; ancestors: Node[] }[] {
  if (
    !snapshot.frontmost ||
    !hasSurfaceIdentity(snapshot.surfaceIdentity) ||
    !bounds(snapshot.windowFrame) ||
    snapshot.nodes.length > 10_000
  )
    return []
  const byIndex = new Map(snapshot.nodes.map((node) => [node.index, node]))

  if (byIndex.size !== snapshot.nodes.length) return []
  const locks = axLocks(snapshot.nodes, snapshot)
  const folded = foldedItems(snapshot.nodes)

  return snapshot.nodes.flatMap((node) => {
    if (
      !node.element_token ||
      folded.has(node.index) ||
      !bounds(node.frame) ||
      node.enabled === false ||
      !localRole(node.role) ||
      !Number.isSafeInteger(node.depth) ||
      node.depth < 0 ||
      node.depth > 64 ||
      // An open menu may go past the edges of the window it belongs to.
      (node.role !== 'AXMenuItem' &&
        !contains(snapshot.windowFrame, {
          x: node.frame.x + node.frame.width / 2,
          y: node.frame.y + node.frame.height / 2,
        }))
    )
      return []
    const ancestors: Node[] = []
    let entry = node

    // The driver skips silent containers, as around a web page, but keeps the depth.
    while (entry.parent_index !== null) {
      const parent = byIndex.get(entry.parent_index)

      if (!parent || parent.depth >= entry.depth || parent.role === 'AXSecureTextField') return []
      ancestors.unshift(parent)
      entry = parent
    }
    if (entry.depth !== 0) return []
    const relativeBounds = relative(node.frame, snapshot.windowFrame)
    const target: OverlayTarget = {
      windowId: snapshot.window_id,
      appPid: snapshot.pid,
      displayId: snapshot.displayId,
      scale: snapshot.scale,
      bounds: { ...node.frame },
      snapshotId: snapshot.snapshot_id,
      appName: redactAxLabel(snapshot.appName) || 'App',
      redactedWindowTitle: redactAxLabel(snapshot.windowTitle) || null,
      semantic: {
        role: node.role,
        redactedLabel: redactAxLabel(node.label ?? node.title ?? ''),
        hierarchy: ancestors.map(({ role }) => role),
        relativeBounds,
      },
    }

    if (!isOverlayTarget(target)) return []
    const fingerprint = ({ role, label, title, description, automation_id }: Node) => [
      role,
      label,
      title,
      description,
      automation_id,
    ]
    const identity = hash([
      target.windowId,
      target.appPid,
      snapshot.surfaceIdentity,
      snapshot.appName,
      snapshot.windowTitle,
      ancestors.map(fingerprint),
      fingerprint(node),
      relativeBounds,
    ])

    return [
      {
        node,
        ancestors,
        ax: {
          target,
          identity,
          controlIdentity: controlIdentityOf(node),
          token: node.element_token,
          geometryExpiresAt: snapshot.observedAt + AX_GEOMETRY_TTL_MS,
          ...locks(node, ancestors),
        },
      },
    ]
  })
}

export function createAxResolver(decide: Decide) {
  return {
    async resolve(snapshot: AxSnapshot, query: AxQuery, signal: AbortSignal): Promise<Resolution> {
      if (query.floor === 'deny') return { error: 'policy_denied' }
      if (signal.aborted) return { error: 'target_changed' }
      const wanted = norm(query.label)
      const whole = standsIn(wanted)
      const all = members(snapshot)
      const nth = numberedRequests.get(query.requestId)

      if (nth) {
        const node = nthOf(snapshot.nodes, query.role, query.label, nth)
        const found = node && all.find((member) => member.node.index === node.index)

        return found
          ? { target: found.ax, risk: query.floor }
          : { error: node ? 'target_not_found' : 'target_changed' }
      }
      const ranked = all
        .filter(({ node }) => node.role === query.role)
        .map((member) => {
          const { node } = member
          const title = norm(node.title?.slice(0, 2048) ?? '')
          const label = norm(node.label?.slice(0, 2048) ?? '')
          const description = norm(node.description?.slice(0, 2048) ?? '')
          const score =
            wanted === ''
              ? Number(nameless(node)) + 1
              : label === wanted
                ? 8
                : title === wanted
                  ? 7
                  : label.includes(wanted) || title.includes(wanted)
                    ? whole(label, node) || whole(title, node)
                      ? 4
                      : 3
                    : description.includes(wanted)
                      ? 2
                      : 0

          return { ...member, score }
        })
        .sort((a, b) => b.score - a.score || a.node.index - b.node.index)
      const best = ranked[0]

      if (!best || (best.score === 0 && wanted)) {
        const named = namedAlike(all, wanted, query.action === 'type_text')

        if (named) return { target: named.ax, risk: query.floor }
      }
      if (!best) return { error: all.length > 0 ? 'target_not_found' : 'target_changed' }
      if ((best.score >= 4 || wanted === '') && best.score > (ranked[1]?.score ?? -1))
        return { target: best.ax, risk: query.floor }
      const folder = favoriteFolder(ranked.filter(({ score }) => score === best.score))

      if (folder && best.score >= 7) return { target: folder.ax, risk: query.floor }
      if (best.score === 3) return { error: 'target_not_found' }
      if (ranked.length < 2) return { error: 'target_changed' }
      const sendable = ranked.filter(({ node }) => isExportableRole(node.role)).slice(0, 15)

      if (sendable.length < 2) return { error: 'target_changed' }
      const candidates = sendable.map(({ node }, i) => ({
        id: 'c' + String(i + 1),
        ...exportAxNode(node),
      }))
      const answer = await decide(
        { ...query, label: exportAxLabel(query.label), candidates },
        signal,
      )

      if (signal.aborted) return { error: 'target_changed' }
      if (!answer.ok)
        return best.score === 0 && answer.reason === 'consent_required'
          ? { error: 'target_not_found' }
          : { decisionFailure: answer.reason }
      const selected = candidates.findIndex((c) => c.id === answer.candidateId)
      const picked = sendable[selected]
      const chosen = picked ?? (best.score > 0 ? best : null)
      const nodes = ranked.map(({ node }) => node)
      const doubt = chosen && choiceDoubt(query.label, chosen.node, nodes)

      if (doubt) return { error: doubt }
      if (!picked || answer.risk === 'deny') return { error: 'target_changed' }

      return {
        target: picked.ax,
        risk: query.floor === 'approval' ? 'approval' : answer.risk,
      }
    },
    point(snapshot: AxSnapshot, point: { x: number; y: number }): AxTarget | null {
      if (!bounds(snapshot.windowFrame) || !contains(snapshot.windowFrame, point)) return null
      // Only geometry is consulted for a secure control. Its label/value are never read.
      if (
        snapshot.nodes.some(
          (node) =>
            node.role === 'AXSecureTextField' &&
            (!bounds(node.frame) || contains(node.frame, point)),
        )
      )
        return null
      const hits = members(snapshot)
        .filter(({ ax }) => contains(ax.target.bounds, point))
        .sort((a, b) => b.node.depth - a.node.depth)
      const first = hits[0]

      return first && hits.slice(1).every(({ node }) => first.ancestors.includes(node))
        ? first.ax
        : null
    },
    reobserve(snapshot: AxSnapshot, { drop, ...initial }: AxTarget): AxTarget | null {
      const end = drop && this.reobserve(snapshot, drop)

      if (drop && !end) return null
      const matches = members(snapshot).filter(({ ax }) => ax.identity === initial.identity)

      const next = matches[0]?.ax

      if (
        matches.length !== 1 ||
        !next ||
        next.token === initial.token ||
        next.target.snapshotId === initial.target.snapshotId
      )
        return null

      return end ? { ...next, drop: end } : next
    },
  }
}
