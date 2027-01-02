// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import path from 'node:path'

import { app } from 'electron'

import { localEncoder } from '../../../backend/src/mexerica/memory-hybrid/encoder.ts'
import { driveRequest } from '../../src/mexerica/drive/paths.ts'
import { stillCurrent } from '../account-request.ts'
import { agentAccount, callJson } from '../agent/http.ts'
import { pickPaths } from '../main/dialogs.ts'

import { ProjectCatalog } from './catalog.ts'
import { digest } from './sources-git.ts'
import { sensitive } from './sources.ts'
import { sync, sharedSources } from './sync.ts'

import type { Scope } from './catalog.ts'
import type { DriveDoc } from '../../src/mexerica/drive/contract.ts'
import type {
  MemoryProject,
  ProjectCommand,
  ProjectResult,
  RecallMode,
} from '../../src/mexerica/project-memory/contract.ts'
import type { SignedIn } from '../account-request.ts'
import type { IpcMainInvokeEvent } from 'electron'

// Read only the operator's process environment, never a project, shell profile or IPC command.
const directory = process.env.MEXERICA_MEMORY_ENCODER_DIR
const encoder = directory && path.isAbsolute(directory) ? () => localEncoder(directory) : undefined

// Warm in parallel with app startup so the first project turn can benefit.
if (encoder) void app.whenReady().then(encoder)

let local: ProjectCatalog | undefined

function catalog() {
  local ??= new ProjectCatalog(path.join(app.getPath('userData'), 'project-memory'))

  return local
}

function owner(account: SignedIn, teamId: string): Scope {
  const { userId, api, signal } = account

  if (!userId) throw new Error('Missing local user')

  return { api, userId, signal, teamId }
}

async function projectMemory(
  event: IpcMainInvokeEvent,
  teamId: string,
  cmd: ProjectCommand,
): Promise<ProjectResult> {
  const account = await agentAccount()
  const scope = owner(account, teamId)
  const store = catalog()

  switch (cmd.kind) {
    case 'sync': {
      const writing = cmd.request.action === 'create' || cmd.request.action === 'edit'
      const folders = writing ? store.list(scope).flatMap((project) => project.folders) : []

      return sync(account, teamId, cmd.request, undefined, folders)
    }
    case 'list':
      return { projects: store.list(scope) }
    case 'pick': {
      const picked = await pickPaths(event, ['openDirectory', 'multiSelections'])

      stillCurrent(account)
      if (picked.length <= 8) await store.authorizePicked(scope, picked)

      return { projects: store.list(scope), picked }
    }
    case 'inspect':
    case 'remove':
    case 'remember':
    case 'save': {
      if (
        cmd.kind === 'save' &&
        (sensitive(cmd.project.note) ||
          sensitive(cmd.project.name) ||
          cmd.project.decisions?.some((d) => sensitive(d.text)))
      )
        return { projects: store.list(scope), sensitive: true }

      if (cmd.kind === 'save' && cmd.project.sharedId) {
        const previous = store.list(scope).find((p) => p.id === cmd.project.id)

        if (previous?.sharedId !== cmd.project.sharedId) {
          const linked = await sync(account, teamId, { action: 'read', id: cmd.project.sharedId })

          if (linked.shared?.id !== cmd.project.sharedId) throw new Error('Unavailable project')
        }
      }

      return store.change(scope, cmd)
    }
  }
}

async function references(account: SignedIn, teamId: string, project: MemoryProject) {
  async function load(id: string, wiki: boolean) {
    if (!id) return []
    const { path: route } = driveRequest(teamId, {
      kind: 'read',
      id,
      version: wiki ? 'wiki' : undefined,
    })
    // Reuse the authenticated Drive route on each turn. No stored copy or fallback to a draft.
    const doc = await callJson<DriveDoc>('GET', route, undefined, 750, account).catch(() => null)

    if (
      doc?.id !== id ||
      doc.archived ||
      typeof doc.content !== 'string' ||
      (wiki
        ? doc.scope !== 'team' || doc.sequence !== undefined
        : doc.scope !== 'personal' || doc.ownerId !== account.userId)
    )
      return []

    return [
      {
        path: `${(wiki ? 'Wiki/' : 'Personal/') + doc.id}-v${String(doc.version)}`,
        hash: digest(doc.content),
        text: doc.content,
      },
    ]
  }

  // The transport allows 1.5 s in total. Keep all remote reads in one
  // 750 ms window so a missing Drive document cannot starve the project.
  return (
    await Promise.all([
      load(project.wikiId, true),
      load(project.personalId, false),
      project.sharedId ? sharedSources(account, teamId, project.sharedId).catch(() => []) : [],
    ])
  ).flat()
}

export async function projectPromptMemory(input: {
  userId: string
  teamId: string
  path: string
  query: string
  sessionId: string
}) {
  const account = await agentAccount()

  if (account.userId !== input.userId || !input.sessionId) return
  const result = await catalog().recall(
    owner(account, input.teamId),
    input.path,
    input.query,
    (project) => references(account, input.teamId, project),
    encoder,
  )

  stillCurrent(account)

  return result
}

export const projectMemoryChannels = {
  'mexerica:projectMemory': projectMemory,
  'mexerica:personalRecall': async (_e: unknown, teamId: string, id: string, mode: RecallMode) => {
    if (!/^[a-f0-9]{24}$/i.test(id) || !/^[a-f0-9]{24}$/i.test(teamId))
      throw new Error('Invalid memory')

    return callJson('PUT', `/agent/memories/${id}/recall?scope=personal&teamId=${teamId}`, {
      mode,
    })
  },
}
