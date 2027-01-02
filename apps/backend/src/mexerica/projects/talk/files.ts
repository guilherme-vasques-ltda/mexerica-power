// The project's files in an answer of its conversation (MEP-2716). The sender's computer adds the
// only tools, over its own copy; here each call is allowed one at a time, and only while the person
// still sees the project and the project still gives its Agents that repository.
import { reposForBots } from '../schema'

import type { ProjectDoc } from '../schema'
import type {
  OpenAbPermissionHandler,
  OpenAbPermissionOutcome,
} from '@/lib/claude-code-preview/openab-acp-session'

/** The runtime says it holds the lock: the Desktop's Claude Code or Pi with the project files. */
export const PROJECT_FILES_MARK = 'mexerica-project-files.1'
/** Its app also has the confirmation, so a turn may prepare changes. */
export const PROJECT_WRITES_MARK = 'mexerica-project-files.2'

const named = (names: string[]) => names.map((name) => `mcp__mexerica_files__${name}`)
const READS = named(['read_file', 'list_files', 'search_text'])
/** Preparing aside only: what is saved, the person confirms in the app. */
const WRITES = named(['write_file', 'edit_file'])

const repoName = (fullName: string) => fullName.slice(fullName.indexOf('/') + 1).toLowerCase()

/** `project` is read again at every call; null once the person may no longer go on. */
export function projectFilesPermit(
  project: () => Promise<ProjectDoc | null>,
  writes = false,
): OpenAbPermissionHandler {
  const tools = new Set(writes ? [...READS, ...WRITES] : READS)

  return async ({ toolCall, options }): Promise<OpenAbPermissionOutcome> => {
    const { repo } = (toolCall.rawInput ?? {}) as { repo?: unknown }
    const now = tools.has(toolCall.name ?? toolCall.title) ? await project() : null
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
