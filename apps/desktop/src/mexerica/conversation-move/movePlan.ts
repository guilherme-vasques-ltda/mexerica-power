// Mexerica (MEP-2769): what a move would leave behind or change, which is all it asks about.
// Files that go along are not a question.
import { t } from '../../i18n/index.ts'
import { localAgentMoveWarning, moveNotice } from '../../lib/localAgentSharing'

import { destinationNotice } from './destination'
import { carryFilesPlan } from './files'
import { readCarryFilesSetting } from './preference'
import { servicesNeedReview } from './services'

import type { ProjectChangeFile } from '../../api/agent-types'
import type { MoveDestinationCheck } from './destination'
import type { MoveRequest, MovePlan } from './moveStore'

function unsentLine(unsent: MoveDestinationCheck['unsent'], name: string): string | undefined {
  if (!unsent || unsent.state === 'clean') return undefined
  if (unsent.state === 'unknown')
    return t('Could not check {name} for changes that were not sent.', { name })
  if (unsent.noRemote) return t('This folder is not on GitHub. Its files stay on {name}.', { name })
  const items = unsentItems(unsent)

  return items && t('Not sent to GitHub, so they stay on {name}: {items}.', { name, items })
}

/** "3 files and 1 unsent commit". */
export function unsentItems({ files, commits }: { files: number; commits: number }) {
  const counted = [
    files === 1 ? t('1 file') : files > 1 && t('{count} files', { count: String(files) }),
    commits === 1
      ? t('1 unsent commit')
      : commits > 1 && t('{count} unsent commits', { count: String(commits) }),
  ].filter((part): part is string => Boolean(part))

  return counted.length > 1
    ? t('{first} and {second}', { first: counted[0] ?? '', second: counted[1] ?? '' })
    : counted[0]
}

export function movePlan(
  request: MoveRequest,
  check: MoveDestinationCheck | null,
  selectedProjectChanges: ProjectChangeFile[] = [],
) {
  const { target } = request
  const to = { label: request.to.name }
  const trust = localAgentMoveWarning(target.instance, target.access, target.viewerId)
  const files = carryFilesPlan(check ? { ...check, ...to } : null, readCarryFilesSetting())
  const waits = check?.waitsForTurn === true
  const projectChanges = check?.projectChanges
  const projectChangeLine = !projectChanges
    ? undefined
    : 'unavailable' in projectChanges
      ? t('Status unavailable')
      : projectChanges.files.length > 0
        ? t('{count} project changes are available to copy.', {
            count: String(projectChanges.files.length),
          })
        : undefined
  const reasons = [
    unsentLine(check?.unsent, request.from.name),
    moveNotice(to, trust, check),
    destinationNotice(to, check),
    files.withoutFiles ? files.notice : undefined,
    projectChangeLine,
    // An older server stops the response to move, so the person says so first.
    !waits && request.busy && request.surface === 'composer'
      ? t('The response in progress will be stopped.')
      : undefined,
  ].filter((line): line is string => Boolean(line))
  const ask = reasons.length > 0 || servicesNeedReview(check?.services)
  const plan: MovePlan = {
    waits: waits && request.surface === 'composer',
    grant: Boolean(check?.canGrant && check.losing.length > 0),
    carryFiles: files.carry,
    projectChanges: selectedProjectChanges,
  }

  return {
    ask,
    plan,
    // Keep the durable conversation history distinct from project files or unsent work below.
    lines: ask
      ? [
          t('The conversation history moves to {name}.', { name: request.to.name }),
          ...reasons,
          ...(files.carry && files.notice ? [files.notice] : []),
        ]
      : [],
    docs: trust !== undefined,
    withoutFiles: files.withoutFiles,
    ...(check?.services ? { services: check.services } : {}),
    ...(check?.projectChanges ? { projectChanges: check.projectChanges } : {}),
  }
}
