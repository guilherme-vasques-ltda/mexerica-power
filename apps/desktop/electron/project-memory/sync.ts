// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { stillCurrent } from '../account-request.ts'
import { callJson } from '../agent/http.ts'

import { digest } from './sources-git.ts'
import { sensitive } from './sources.ts'

import type {
  ProjectResult,
  SharedCommand,
  SharedContent,
  SharedDirectory,
  SharedGrant,
  SharedProject,
} from '../../src/mexerica/project-memory/contract.ts'
import type { SignedIn } from '../account-request.ts'

function key(value: string) {
  if (typeof value !== 'string' || !/^[a-f0-9]{24}$/.test(value))
    throw new Error('Invalid project reference')

  return value
}
function grants(entries: SharedGrant[]) {
  return entries.map(({ id, role }) => {
    if (role !== 'reader' && role !== 'editor') throw new Error('Invalid role')

    return { id: key(id), role }
  })
}
function text(value: string) {
  if (typeof value !== 'string') throw new Error('Invalid project text')

  return value
}
function content({ name, note, decisions }: SharedContent) {
  return { name: text(name), note: text(note), decisions: decisions.map(text) }
}

// Never forward a local project or an IPC object. Rebuild the public schema
// here as well as validating the strict schema on the server.
function requestBody(cmd: Exclude<SharedCommand, { action: 'list' | 'read' }>) {
  if (cmd.action === 'create') return { content: content(cmd.content), grants: grants(cmd.grants) }
  const { revision, action } = cmd

  if (!Number.isSafeInteger(revision) || revision < 1) throw new Error('Invalid revision')
  if (action === 'access') return { action, revision, grants: grants(cmd.grants) }
  if (action === 'edit') return { action, revision, content: content(cmd.content) }
  if (action === 'remove') return { action, revision }
  throw new Error('Invalid project operation')
}

export async function sync(
  account: SignedIn,
  teamId: string,
  cmd: SharedCommand,
  timeout?: number,
  privateFolders: string[] = [],
): Promise<ProjectResult> {
  const base = `/agent/teams/${key(teamId)}/shared-projects`
  const empty = { projects: [] }

  if (cmd.action === 'list')
    return {
      ...empty,
      directory: await callJson<SharedDirectory>('GET', base, undefined, timeout, account),
    }
  const url = cmd.action === 'create' ? base : `${base}/${key(cmd.id)}`

  if (cmd.action === 'read') {
    const shared = await callJson<SharedProject>('GET', url, undefined, timeout, account)

    if (shared.id !== cmd.id) throw new Error('Unexpected shared project')

    return { ...empty, shared }
  }
  const body = requestBody(cmd)

  if (
    'content' in body &&
    body.content &&
    [body.content.name, body.content.note, ...body.content.decisions].some(
      (value) =>
        sensitive(value) ||
        privateFolders.some((folder) => folder.length > 1 && value.includes(folder)) ||
        /(?:file:\/\/|\b[a-z]:[\\/]|~\/|\\\\[^\\\s]+\\)/i.test(value) ||
        /(?:^|[\s(`'"])\/(?:users|home|workspaces?|projects?|volumes|private|tmp|root|mnt|code)\//i.test(
          value,
        ),
    )
  )
    return { ...empty, sensitive: true }
  try {
    const method = cmd.action === 'create' ? 'POST' : 'PATCH'
    const result = await callJson<SharedProject>(method, url, body, timeout, account)

    stillCurrent(account)

    return cmd.action === 'remove' ? empty : { ...empty, shared: result }
  } catch (error) {
    stillCurrent(account)
    if (error instanceof Error && 'code' in error) {
      if (error.code === 'project_conflict') return { ...empty, conflict: true }
      if (error.code === 'project_sensitive') return { ...empty, sensitive: true }
    }
    throw error
  }
}

// Just-in-time content, never written to the local project or a cached synopsis.
export async function sharedSources(account: SignedIn, teamId: string, id: string) {
  const { shared } = await sync(account, teamId, { action: 'read', id }, 750)

  if (shared?.id !== id || !Number.isSafeInteger(shared.revision)) return []
  const suffix = `${id}-v${String(shared.revision)}`
  const sources = [
    { path: `Shared-note-${suffix}`, text: [shared.name, shared.note].join('\n') },
    ...shared.decisions.map((value, i) => ({
      path: `Shared-decision-${suffix}-${String(i + 1)}`,
      text: value,
    })),
  ]

  return sources.map((item) => ({ ...item, hash: digest(item.text) }))
}
