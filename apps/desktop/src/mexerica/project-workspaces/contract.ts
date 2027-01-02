// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { GuestPreview, GuestPublished } from '../../../shared/mexerica/guest-folders.ts'
import type { TaskChanges } from '../../../shared/mexerica/task-changes.ts'
import type { WorkspaceSetRemoval } from '../../../shared/mexerica/workspace-set-removal.ts'
import type { PublishPreview, PublishSelection } from '../../../shared/mexerica/worktree-publish.ts'

export type {
  ChangedFileStatus,
  ChangedFileView,
  TaskChanges,
} from '../../../shared/mexerica/task-changes.ts'
export type WorktreeForkRequest = { sessionId: string; isolated: true }

export type WorkspaceSelection =
  | { mode: 'folder' }
  | {
      mode: 'worktree'
      branchSlug: string
      repos?: string[]
      alternative?: string
      prepare?: Pick<ProjectCommand, 'id' | 'updatedAt'>
    }
  | { mode: 'existing'; worktreeId: string }

export type WorktreeRecord = {
  id: string
  sessionId: string | null
  sessionHistory?: string[]
  runtimeId: string
  projectId: string
  projectKey: string
  repositoryId: string
  sourceRoot: string
  relativeProjectPath: string
  worktreeRoot: string
  workspacePath: string
  branch: string
  baseBranch: string
  baseCommit: string
  createdAt: number
  state: 'creating' | 'ready' | 'missing' | 'closed'
  pullUrl?: string
  pullNumber?: number
  setId?: string
  /** Made to write a plan in: it holds what the person has not saved, so it is never published. */
  forPlan?: boolean
}

export type WorkspaceSetRecord = {
  id: string
  slug: string
  branch: string
  root: string
  sessionId: string | null
  runtimeId: string
  members: WorktreeRecord[]
  createdAt: number
  closedAt?: number
}

export type WorkspaceSetStatus = {
  set: WorkspaceSetRecord
  members: { id: string; status: WorktreeStatus; closed: boolean }[]
}

export type WorktreeStatus = {
  id: string
  branch: string | null
  head: string | null
  dirty: boolean
  staged: number
  modified: number
  untracked: number
  ignored: number
  ahead: number | null
  behind: number | null
  conflicts: string[]
  operation: 'rebase' | 'other' | null
  locked: boolean
  missing: boolean
}

export type CommandDraft = {
  name: string
  executable: string
  args: string[]
  cwd: string
  autoStart: boolean
  keepRunning: boolean
}

export type ProjectCommand = CommandDraft & { id: string; createdAt: number; updatedAt: number }

export type CommandState =
  | 'stopped'
  | 'starting'
  | 'running'
  | 'stopping'
  | 'restarting'
  | 'exited'
  | 'failed'
  | 'circuit-open'

export type CommandSnapshot = {
  state: CommandState
  pid?: number
  startedAt?: number
  code?: number | null
  signal?: string | null
  restarts: number
  retryAt?: number
}

export type OutputChunk = { cursor: number; stream: 'stdout' | 'stderr'; text: string }
export type CommandContext = { projectId: string; workspaceId?: string }
export type ProjectWorkspace = {
  id: string
  projectKey: string
  path: string
  baseBranch: string | null
}
export type WorktreePublishStep = 'commit' | 'push' | 'review'

export type WorktreeAction =
  | 'rebase'
  | 'continue'
  | 'abort'
  | 'merge'
  | 'close'
  | 'complete'
  | 'discard'
  | 'folder'
  | 'delete-branch'

export type WorkspaceRequests = {
  'project-workspaces:authorize': { input: { path: string }; result: ProjectWorkspace | null }
  'project-workspaces:project': { input: { path: string }; result: ProjectWorkspace | null }
  'project-workspaces:list': { input: null; result: WorktreeRecord[] }
  'project-workspaces:repositories': {
    input: { path: string }
    result: { name: string; branch: string }[]
  }
  'project-workspaces:create-set': {
    input: {
      projectId: string
      repos: string[]
      sessionId: string
      runtimeId: string
      branchSlug: string
    }
    result: WorkspaceSetRecord
  }
  'project-workspaces:sets': { input: null; result: WorkspaceSetRecord[] }
  'project-workspaces:set-status': { input: { id: string }; result: WorkspaceSetStatus }
  'project-workspaces:set-action': {
    input: { id: string; action: 'complete' | 'discard' }
    result: WorkspaceSetRemoval
  }
  'project-workspaces:create': {
    input: {
      projectId: string
      sessionId: string
      runtimeId: string
      branchSlug: string
      snapshot?: boolean
    }
    result: WorktreeRecord
  }
  /** Removes the copy a plan was made in, once the conversation works in the project itself. */
  'project-workspaces:plan-done': { input: { sessionId: string }; result: boolean }
  'project-workspaces:fork': {
    input: { sourceSessionId: string; sessionId: string; runtimeId: string }
    result: WorktreeRecord | null
  }
  'project-workspaces:attach': {
    input: { projectId: string; sessionId: string; runtimeId: string; id: string }
    result: WorktreeRecord
  }
  'project-workspaces:release': { input: { id: string; sessionId: string }; result: boolean }
  'project-workspaces:terminal': { input: { id: string; tabId: string }; result: boolean }
  'project-workspaces:can-send': {
    input: { sessionId: string; runtimeId?: string }
    result: boolean
  }
  'project-workspaces:status': { input: { id: string; recover?: boolean }; result: WorktreeStatus }
  'project-workspaces:changes': {
    input: { id: string; ignoreWhitespace?: boolean }
    result: TaskChanges
  }
  'project-workspaces:action': { input: { id: string; action: WorktreeAction }; result: boolean }
  /** What guests of the copy's conversation would read. Nothing is sent. */
  'project-workspaces:guest-preview': {
    input: { id: string; sessionId: string }
    result: GuestPreview
  }
  /** Sends the previewed version; refused when the copy or its conversation changed since. */
  'project-workspaces:guest-publish': {
    input: { id: string; sessionId: string; digest: string }
    result: GuestPublished
  }
  'project-workspaces:publish-preview': { input: { id: string }; result: PublishPreview }
  'project-workspaces:publish': {
    input: {
      id: string
      step: WorktreePublishStep
      message?: string
      selection?: PublishSelection
      expectedHead?: string
      expectedTarget?: string
    }
    result: { sha?: string | null; pullUrl?: string; pullNumber?: number }
  }
  'project-workspaces:publish-cancel': { input: { id: string }; result: boolean }
  /** The copies as they were last recorded: unlike `list`, never checks folders nor writes. */
  'project-workspaces:copies': { input: Record<string, never>; result: WorktreeRecord[] }
  'project-workspaces:usage': {
    input: { id: string }
    result: { bytes: number | null }
  }
  'project-commands:subscribe': { input: Record<string, never>; result: boolean }
  'project-commands:list': {
    input: CommandContext
    result: { cwd: string; commands: (ProjectCommand & { run: CommandSnapshot })[] }
  }
  'project-commands:save': {
    input: CommandContext & { id?: string; draft: CommandDraft }
    result: boolean
  }
  'project-commands:delete': { input: CommandContext & { id: string }; result: boolean }
  'project-commands:revoke': { input: CommandContext; result: boolean }
  'project-commands:activate': { input: CommandContext; result: boolean }
  'project-commands:start': {
    input: CommandContext & { id: string; expectedUpdatedAt?: number }
    result: boolean
  }
  'project-commands:stop': { input: CommandContext & { id: string }; result: boolean }
  'project-commands:restart': { input: CommandContext & { id: string }; result: boolean }
  'project-commands:output': {
    input: CommandContext & { id: string; cursor: number }
    result: OutputChunk[]
  }
}
export type WorkspaceChannel = keyof WorkspaceRequests

export type WindowProjectWorkspacesApi = {
  onProjectCommandsChanged(listener: (teamId: string) => void): () => void
  projectWorkspace<K extends WorkspaceChannel>(
    channel: K,
    teamId: string,
    input: WorkspaceRequests[K]['input'],
  ): Promise<WorkspaceRequests[K]['result']>
}
