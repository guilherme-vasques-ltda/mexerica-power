// The project's files in an answer of its conversation (MEP-2716). The sender's computer adds the
// only tools, over its own copy; here each call is allowed one at a time, and only while the person
// still sees the project and the project still gives its Agents that repository.
import { reposForBots } from '../schema'

import type { ProjectDoc } from '../schema'
import type {
  OpenAbPermissionHandler,
  OpenAbPermissionOutcome,
} from '@/lib/claude-code-preview/openab-acp-session'

/** The runtime says it holds the lock: the Desktop's Claude Code with the project file server. */
export const PROJECT_FILES_MARK = 'mexerica-project-files.1'

const TOOLS = new Set(
  ['read_file', 'list_files', 'search_text'].map((name) => `mcp__mexerica_files__${name}`),
)

const repoName = (fullName: string) => fullName.slice(fullName.indexOf('/') + 1).toLowerCase()

/** `project` is read again at every call; null once the person may no longer go on. */
export function projectFilesPermit(
  project: () => Promise<ProjectDoc | null>,
): OpenAbPermissionHandler {
  return async ({ toolCall, options }): Promise<OpenAbPermissionOutcome> => {
    const { repo } = (toolCall.rawInput ?? {}) as { repo?: unknown }
    const now = TOOLS.has(toolCall.name ?? toolCall.title) ? await project() : null
    const allowed =
      typeof repo === 'string' &&
      reposForBots(now?.repos ?? []).some((one) => repoName(one.fullName) === repo.toLowerCase())
    // Once, for this call: never a rule that answers the next one.
    const option = options.find((one) => one.kind === (allowed ? 'allow_once' : 'reject_once'))

    return option
      ? { outcome: { outcome: 'selected', optionId: option.optionId } }
      : { outcome: { outcome: 'cancelled' } }
  }
}
