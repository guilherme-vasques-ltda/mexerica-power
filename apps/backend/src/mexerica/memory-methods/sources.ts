// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { z } from 'zod'

import { resolveRecordsProvider } from '@/lib/agent/memory-slots/records-wire'
import { listMethodCandidates } from '@/mexerica/memory-control/candidates'
import { allows, digest } from '@/mexerica/memory-control/settings'

import { acceptedProposals, methodText } from './proposals'

import type { MethodProposal } from './proposals'
import type { Decision } from './store'
import type { Owner, Preferences } from '@/mexerica/memory-control/settings'

// Line breaks in the provider's formatted playbook are structural. Reject
// controls in every original field, including bidi, joiners and variation selectors.
export const visibleText = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .refine(
      (s) =>
        Boolean(s.trim()) &&
        !/[\p{C}\p{Default_Ignorable_Code_Point}\p{Zl}\p{Zp}\u2800]/u.test(s) &&
        !/[^\S ]/u.test(s),
    )
const visible = visibleText(4000)
const playbook = z.object({
  status: z.literal('active'),
  revision: z.number().int().positive(),
  title: visible,
  triggerSignals: z.array(visible),
  investigationPath: z
    .array(z.object({ action: visible, check: visible, nextWhen: visible.optional() }))
    .min(1),
  traps: z.array(visible),
  doNotUseWhen: z.array(visible),
})

export type MethodView = {
  row: Decision
  text: string
  proposal?: Pick<MethodProposal, 'title' | 'origin'>
}

export async function liveMethods(
  owner: Owner,
  prefs: Preferences,
  saved: Decision[],
  discover: boolean,
) {
  const { userId, teamId } = owner
  const resolved = resolveRecordsProvider()
  const records = resolved?.provider.records
  const methods = new Map<string, MethodView>()

  if (prefs.paused || resolved?.providerId !== 'native' || !records) return methods
  const previous = new Map(saved.map((row) => [row._id, row]))

  function add(
    source: Decision['source'],
    memoryId: string,
    sourceRevision: number,
    text: string,
    stamp: string[] | [string, z.infer<typeof playbook>],
    proposal?: MethodView['proposal'],
  ) {
    if (text.length > 16000) return
    const _id = digest(userId, teamId, source, memoryId, sourceRevision, text, stamp)
    const row: Decision = previous.get(_id) ?? {
      userId,
      teamId,
      source,
      memoryId,
      sourceRevision,
      ...(source === 'playbook' ? { sourceUpdatedAt: stamp[0] } : {}),
      _id,
      revision: _id,
      proofs: [],
    }

    if (discover || row.approvedAt) methods.set(_id, { row, text, proposal })
  }
  const viewer = { userId, teamId, scope: 'team' as const }
  const items = discover
    ? (await records.list({ viewer, state: 'live', cursor: null, limit: 100 })).items
    : []
  const seen = new Set(items.map((item) => item.id))

  // Decisions must keep working when a playbook rolls off the first page.
  for (const row of saved) {
    if (row.source !== 'playbook' || seen.has(row.memoryId)) continue
    seen.add(row.memoryId)
    const item = await records.get(row.memoryId, viewer)

    if (item) items.push(item)
  }
  for (const item of items) {
    if (item.kind !== 'playbook' || item.disabledAt || (item.convId && !allows(prefs, item.convId)))
      continue
    const parsed = playbook.safeParse(item.extra?.playbook)

    if (!parsed.success) continue
    // Capsules are model assertions. Never surface them or use them as proof.
    add('playbook', item.id, parsed.data.revision, item.text, [item.updatedAt, parsed.data])
  }
  if (!discover && !saved.some((row) => row.source === 'personal')) return methods
  for (const c of await listMethodCandidates(userId, teamId)) {
    if (visible.safeParse(c.text).success)
      add(
        'personal',
        c.memoryId,
        c.revision,
        c.text,
        c.evidence.toSorted((a, b) => a.localeCompare(b, 'en')),
      )
  }
  for (const { _id, sessionId, revision, rules, title, origin } of await acceptedProposals(owner)) {
    if (allows(prefs, sessionId))
      add('personal', _id, revision, methodText(rules), [_id], { title, origin })
  }

  return methods
}
