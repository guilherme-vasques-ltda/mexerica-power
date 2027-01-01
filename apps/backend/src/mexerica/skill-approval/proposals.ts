// The changes an Agent proposed in one conversation and that still wait for an administrator,
// with the instructions before and after, so the card there can compare them (MEP-2643). The
// decision stays in the approval queue, which checks the same revision again.
import { editView } from './edits'

import type { SkillApprovalRouteDeps } from './routes'

/** Instructions longer than this are reviewed on the Skills page, not in the conversation. */
const MAX_TEXT_BYTES = 100_000

export async function conversationProposals(
  deps: SkillApprovalRouteDeps,
  scope: string,
  sessionId: string,
) {
  const proposals = []

  for (const skill of await deps.store().held(scope)) {
    const { edit, name } = skill

    if (!edit || skill.conversationId !== sessionId) continue
    const files = await deps.files(scope, name)

    if (files.length === 0) continue
    const view = editView(edit, files)

    proposals.push({
      name,
      byBot: skill.source === 'agent',
      requestedBy: skill.requestedBy,
      requestedAt: skill.requestedAt.toISOString(),
      changes: view.changes,
      revision: view.revision,
      ...(await instructions(deps, scope, name, edit, view.revision)),
    })
  }

  return proposals
}

/**
 * `SKILL.md` as approved and as proposed. Nothing when it cannot be shown whole: too long,
 * unreadable, or changed while it was read, so no text is ever paired with another revision.
 */
async function instructions(
  deps: SkillApprovalRouteDeps,
  scope: string,
  name: string,
  edit: Parameters<typeof editView>[0],
  revision: string,
): Promise<{ instructions: { current: string; proposed: string } | null }> {
  const key = `skills/${name}/SKILL.md`
  const sizes = [
    ...(await deps.files(scope, name)).filter((file) => file.key === key),
    ...edit.changed.filter((file) => file.key === key),
  ]

  if (sizes.some((file) => file.size > MAX_TEXT_BYTES)) return { instructions: null }
  try {
    const current = await deps.text(scope, key, false)
    const proposed = edit.removed.includes(key)
      ? ''
      : edit.changed.some((file) => file.key === key)
        ? await deps.text(scope, key, true)
        : current
    const after = await deps.store().waiting(scope, name)

    if (!after?.edit || editView(after.edit, await deps.files(scope, name)).revision !== revision)
      return { instructions: null }

    return { instructions: { current, proposed } }
  } catch {
    return { instructions: null }
  }
}
