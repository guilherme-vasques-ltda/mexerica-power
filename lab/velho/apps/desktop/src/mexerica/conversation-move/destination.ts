// MEP-1018: what the move dialog says about the destination machine. A server without these
// fields sends neither, and the dialog stays as it was.
import { t } from '../../i18n/index.ts'

import type { ConversationMoveCheck } from '../../api/agent-types'
import type { DestinationServices } from './services.ts'

export type DestinationMemory = { percent: number | null; limit: number | null; blocked: boolean }
export type DestinationFolder = {
  path: string
  status: 'same' | 'found' | 'missing' | 'unknown'
}
export type MoveDestinationCheck = ConversationMoveCheck & {
  memory?: DestinationMemory | null
  folder?: DestinationFolder | null
  /** MEP-2644: absent on older servers and for teams outside the pilot. */
  services?: DestinationServices
}

type Target = { label: string }

/** Why the conversation can't move there now, or undefined when it may. */
export function destinationRefusal(
  target: Target,
  check: MoveDestinationCheck | null,
): string | undefined {
  const memory = check?.memory

  if (!memory?.blocked) return undefined

  return t(
    '{name} is using {percent}% of its memory, above its {limit}% limit, so nothing new starts there. Wait for memory to free up, or pick another machine.',
    {
      name: target.label,
      percent: String(memory.percent ?? 100),
      limit: String(memory.limit ?? 100),
    },
  )
}

/** What the person should know about the project folder before confirming. */
export function destinationNotice(
  target: Target,
  check: MoveDestinationCheck | null,
): string | undefined {
  const folder = check?.folder

  if (folder?.status === 'missing')
    return t(
      'The folder {path} does not exist on {name}, so the conversation continues in its default folder there. Files stay on this machine.',
      { path: folder.path, name: target.label },
    )
  if (folder?.status === 'unknown')
    return t(
      '{name} could not confirm that the folder {path} exists there, so the conversation continues in its default folder there. Files stay on this machine.',
      { path: folder.path, name: target.label },
    )

  return undefined
}
