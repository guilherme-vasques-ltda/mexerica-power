import { UNNAMED } from '@/mexerica/dispatched-tool/permission-name'

import { changesTitle } from '../../../../../packages/file-changes/src/title.ts'

import type { OpenAbPermissionRequest } from '@/lib/claude-code-preview/openab-acp-session'
import type { KnownTool } from '@/lib/claude-code-preview/unattended-permission'

/**
 * A request to change files, with the files and what changes in them: from its own diffs or from
 * the call's earlier notice. One that also opens a folder to later writes stays as it came, since
 * the files alone would not say all it allows.
 */
export function withFileChanges(
  request: OpenAbPermissionRequest,
  known?: KnownTool,
): OpenAbPermissionRequest {
  const { toolCall } = request
  // Its own diffs count alone, even when they cannot be shown.
  const changes = toolCall.diffs ?? known?.fileChanges

  if (toolCall.kind !== 'edit' || toolCall.rawInput !== undefined || known?.mcpToolId)
    return request
  if (!changes?.length || toolCall.grantRoot) return request

  // Cursor's title is its verb and the path, which the change says too. Any other one stays.
  const told =
    toolCall.title === UNNAMED ||
    (changes.length === 1 && toolCall.title.includes(changes[0]!.path))

  return {
    ...request,
    toolCall: { ...toolCall, title: told ? changesTitle(changes) : toolCall.title, changes },
  }
}
