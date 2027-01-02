// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import path from 'node:path'

import { shell } from 'electron'

import { stillCurrent } from '../account-request.ts'
import { localTerminals } from '../local-terminal.ts'
import { guestFolderCopyChannels } from '../mexerica/guest-folders/channels.ts'
import { removePlanCopy } from '../mexerica/plan-copy.ts'
import { projectPublishChannels } from '../mexerica/worktree-publish/channels.ts'
import { projectUsageChannels } from '../mexerica/worktree-usage/channels.ts'
import { requireUuid } from '../project-workspaces/paths.ts'
import {
  assertWorkspaceAvailable,
  validateConversationWorktree,
  conversation,
  maintainWorktree,
  requireNewConversation,
  verifyRuntime,
} from '../project-workspaces/service.ts'
import { taskChanges } from '../project-workspaces/task-changes.ts'
import { worktreeAction } from '../project-workspaces/worktree-actions.ts'
import { queue } from '../project-workspaces/worktree-status.ts'

import { projectCommandChannels } from './channels-project-commands.ts'
import { projectWorkspaceSetChannels } from './channels-project-workspace-sets.ts'
import { pickPaths } from './dialogs.ts'
import { confirmWorktreeRemoval } from './mexerica/confirm-worktree-removal.ts'
import { t } from './i18n.ts'
import { confirm, handler } from './project-workspace-ipc.ts'
import { aheadSummary, changedSummary, plainWorktree } from './project-workspace-plain.ts'

import type { worktreesFor } from '../project-workspaces/service.ts'

const reconciled = new WeakMap<ReturnType<typeof worktreesFor>, Promise<void>>()

function actionTitles() {
  return {
    'delete-branch': t('Delete the finished branch?'),
    discard: t('Discard the isolated copy and its files?'),
    complete: t('Finish the isolated copy?'),
    close: t('Unlink the isolated copy from this conversation?'),
    merge: t('Add this copy to the main project?'),
    rebase: t('Update this copy from the main project?'),
    abort: t('Cancel the update?'),
    continue: t('Continue the update?'),
  }
}
const plainProject = (
  project: { id: string; projectKey: string; path: string; baseBranch: string | null } | null,
) =>
  project && {
    id: project.id,
    projectKey: project.projectKey,
    path: project.path,
    baseBranch: project.baseBranch,
  }

export const projectWorkspaceChannels = {
  'project-workspaces:authorize': handler(
    'project-workspaces:authorize',
    async ({ event, guard, store }, input) => {
      if (typeof input.path !== 'string' || !path.isAbsolute(input.path))
        throw new Error('Invalid project path')
      const [picked] = await pickPaths(event, ['openDirectory'])

      guard()
      if (!picked) return null
      if (path.normalize(picked) !== path.normalize(input.path))
        throw new Error('Choose the selected project folder')
      if (
        !(await confirm(
          event,
          t('Authorize project folder'),
          t('Allow isolated copies and the project commands you approve in {path}.', {
            path: picked,
          }),
          t('Authorize'),
        ))
      )
        return null
      guard()

      return plainProject(await store.authorize(picked, guard))
    },
  ),
  'project-workspaces:project': handler(
    'project-workspaces:project',
    async ({ store }, { path: folder }) => {
      if (typeof folder !== 'string') throw new Error('Invalid project path')

      return plainProject(await store.findProject(folder))
    },
  ),
  'project-workspaces:list': handler('project-workspaces:list', async ({ store, account }) => {
    let ready = reconciled.get(store)

    if (!ready) {
      ready = store
        .reconcile(() => stillCurrent(account))
        .catch((error: unknown) => {
          reconciled.delete(store)
          throw error
        })
      reconciled.set(store, ready)
    }
    await ready

    return store.listForUi().map(plainWorktree)
  }),
  'project-workspaces:create': handler(
    'project-workspaces:create',
    async ({ account, teamId, guard, store }, input) => {
      await verifyRuntime(account, teamId, input.runtimeId)
      await requireNewConversation(account, teamId, input.sessionId)
      guard()

      return plainWorktree(await store.create(input, guard))
    },
  ),
  'project-workspaces:fork': handler(
    'project-workspaces:fork',
    async ({ account, teamId, event, guard, store }, input) => {
      await verifyRuntime(account, teamId, input.runtimeId)
      await requireNewConversation(account, teamId, input.sessionId)
      if (typeof input.sourceSessionId !== 'string' || input.sourceSessionId.length > 200)
        throw new Error('Invalid source conversation')
      const source = await conversation(account, teamId, input.sourceSessionId)

      if (
        source.isOwner !== true ||
        source.runtimeId !== input.runtimeId ||
        source.workspace?.runtimeId !== input.runtimeId
      )
        throw new Error('Source conversation is unavailable')
      const old = store.binding(input.sourceSessionId)
      const project = old
        ? await store.project(old.projectId)
        : await store.findProject(source.workspace.path)

      if (!project?.baseBranch) throw new Error('Source project needs an authorized Git branch')
      if (!(await confirm(event, t('Continue in an isolated copy?'), project.path, t('Continue'))))
        return null
      guard()

      return plainWorktree(
        await store.create(
          {
            projectId: project.id,
            sessionId: input.sessionId,
            runtimeId: input.runtimeId,
            branchSlug: 'fork',
          },
          guard,
          old?.state === 'ready' && old.sessionId === input.sourceSessionId ? old.id : undefined,
        ),
      )
    },
  ),
  'project-workspaces:attach': handler(
    'project-workspaces:attach',
    async ({ account, teamId, guard, store }, input) => {
      await verifyRuntime(account, teamId, input.runtimeId)
      await requireNewConversation(account, teamId, input.sessionId)
      guard()

      return plainWorktree(await store.attach(input, guard))
    },
  ),
  'project-workspaces:can-send': handler(
    'project-workspaces:can-send',
    async ({ account, teamId }, { sessionId, runtimeId }) => {
      requireUuid(sessionId)
      await validateConversationWorktree({ account, teamId, sessionId, runtimeId })

      return true
    },
  ),
  'project-workspaces:status': handler(
    'project-workspaces:status',
    async ({ store, guard }, { id, recover }) => {
      if (recover === true) {
        await store.reconcile(guard, id)
        store.invalidateStatus(id)
      }

      return store.status(id)
    },
  ),
  'project-workspaces:changes': handler(
    'project-workspaces:changes',
    async ({ store }, { id, ignoreWhitespace }) => {
      requireUuid(id)
      if (ignoreWhitespace !== undefined && typeof ignoreWhitespace !== 'boolean')
        throw new Error('Invalid project request')
      const record = store.get(id)

      return queue.run('status', async () => {
        if (record.state === 'ready') await store.checked(record)

        return taskChanges(record, { ignoreWhitespace: ignoreWhitespace === true })
      })
    },
  ),
  'project-workspaces:release': handler(
    'project-workspaces:release',
    async ({ account, teamId, store, guard }, { id, sessionId }) => {
      await requireNewConversation(account, teamId, sessionId)

      return store.release(id, sessionId, guard)
    },
  ),
  'project-workspaces:terminal': handler(
    'project-workspaces:terminal',
    async ({ account, teamId, store, guard, contents }, { id, tabId }) => {
      const record = store.get(id)

      requireUuid(tabId)
      await verifyRuntime(account, teamId, record.runtimeId)
      const cwd = await store.effective(id)

      guard()
      assertWorkspaceAvailable(cwd)
      localTerminals.start(contents, tabId, 80, 24, cwd, record.sessionId ?? undefined)
      account.signal.addEventListener('abort', () => localTerminals.close(contents, tabId), {
        once: true,
      })

      return true
    },
  ),
  'project-workspaces:action': handler('project-workspaces:action', async (ctx, { id, action }) => {
    const { account, teamId, event, store, guard } = ctx
    const record = store.get(id)

    if (action === 'folder') {
      const folder = await store.effective(id)

      guard()
      if (await shell.openPath(folder)) throw new Error('Could not open folder')

      return true
    }
    const titles = actionTitles()

    if (!Object.hasOwn(titles, action)) throw new Error('Invalid worktree action')

    return worktreeAction(
      store,
      id,
      action,
      async (status, current, destination) => {
        const branch = current.branch
        const summary = [
          `${branch} → ${current.baseBranch}`,
          current.worktreeRoot,
          ...(destination ? [destination] : []),
          changedSummary(status.staged + status.modified + status.untracked),
          aheadSummary(status.ahead),
        ].join('\n')
        const title = titles[action]

        return action === 'complete' || action === 'discard'
          ? confirmWorktreeRemoval(ctx, title, summary, [{ record: current, status }])
          : confirm(event, title, summary, t('Confirm'))
      },
      guard,
      (_, destination, operation) =>
        maintainWorktree(
          account,
          teamId,
          record,
          destination,
          (commands, terminals) =>
            confirm(
              event,
              t('Stop workspace processes?'),
              t('{commands} commands and {terminals} terminals are using these directories.', {
                commands,
                terminals,
              }),
              t('Stop'),
            ),
          operation,
        ),
    )
  }),
  'project-workspaces:plan-done': handler(
    'project-workspaces:plan-done',
    ({ account, teamId, guard, store }, { sessionId }) =>
      removePlanCopy({ account, teamId, guard, store, sessionId: requireUuid(sessionId) }),
  ),
  ...projectCommandChannels,
  ...guestFolderCopyChannels,
  ...projectPublishChannels,
  ...projectUsageChannels,
  ...projectWorkspaceSetChannels,
}
