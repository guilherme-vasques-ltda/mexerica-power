// Automation permissions (MEP-1790): what one scheduled automation may do with nobody there to ask.
// Pure: which target a permission names, and whether one native call stays inside it.
import { createHash } from 'node:crypto'

import { credentialTarget, isCriticalPath } from '@/mexerica/command-guard/paths'
import { relativeFile, workspaceRoot } from '@/mexerica/file-touch/activity'
import { isPrivateOrLocalHostname, normalizeHostname } from '@/mexerica/scheduled-gate/guards'

import type { OpenAbPermissionRequest } from '@/lib/claude-code-preview/openab-acp-session'

export const PERMISSION_KINDS = ['read_folder', 'save_folder', 'open_site'] as const
export type PermissionKind = (typeof PERMISSION_KINDS)[number]
export type AutomationAction = { kind: PermissionKind; target: string }

/** Enough for real work, and a list a person can still read. */
export const MAX_PERMISSIONS = 20

const hidden = (path: string) => path.split('/').some((part) => part.startsWith('.'))

const SYSTEM_ROOTS = new Set([
  ...['applications', 'bin', 'boot', 'dev', 'etc', 'lib', 'lib64', 'library', 'private', 'proc'],
  ...['program files', 'program files (x86)', 'programdata', 'run', 'sbin', 'sys', 'system'],
  ...['usr', 'var', 'windows'],
])

/** Folders whose files the computer runs or trusts by itself, wherever the person's home is. */
function systemFolder(folder: string): boolean {
  const parts = folder
    .replace(/^[a-z]:/iu, '')
    .toLowerCase()
    .split('/')
    .filter(Boolean)
  const library = parts.indexOf('library')

  return (
    SYSTEM_ROOTS.has(parts[0] ?? '') ||
    parts.includes('appdata') ||
    (library === 2 && !['cloudstorage', 'mobile documents'].includes(parts[3] ?? ''))
  )
}

/** An absolute folder, never a disk, a home or a system folder whole, with nothing hidden in it. */
function parseFolder(raw: string): string | undefined {
  const folder = workspaceRoot(raw.trim())

  return folder &&
    !hidden(folder) &&
    !isCriticalPath(folder, '/') &&
    !systemFolder(folder) &&
    !credentialTarget([folder], '/')
    ? folder
    : undefined
}

function httpUrl(raw: string): URL | undefined {
  if (!URL.canParse(raw)) return
  const url = new URL(raw)

  return (url.protocol === 'https:' || url.protocol === 'http:') &&
    !url.username &&
    !url.password &&
    !url.port
    ? url
    : undefined
}

const SITE = /^[a-z\d-]+(?:\.[a-z\d-]+)+$/u

/** One public host, exactly: never a pattern, an address or a name of the local network. */
function parseSite(raw: string): string | undefined {
  const text = raw.trim()
  const url = httpUrl(/^https?:\/\//iu.test(text) ? text : `https://${text}`)
  const host = url && normalizeHostname(url.hostname)

  return host && SITE.test(host) && host.length <= 253 && !isPrivateOrLocalHostname(host)
    ? host
    : undefined
}

export function parseTarget(kind: PermissionKind, raw: string): string | undefined {
  if (raw.length > 4096) return

  return kind === 'open_site' ? parseSite(raw) : parseFolder(raw)
}

const FILE_KINDS: Record<string, PermissionKind> = {
  Read: 'read_folder',
  Write: 'save_folder',
  Edit: 'save_folder',
}

export type NativeAction =
  | { kind: 'read_folder' | 'save_folder'; path: string | undefined }
  | { kind: 'open_site'; host: string }

/** The action of a native call, or nothing for any other tool. A file call without the real path keeps it empty. */
export function nativeAction(
  toolCall: OpenAbPermissionRequest['toolCall'],
): NativeAction | undefined {
  const { name = '', kind, realPath } = toolCall
  const file = Object.hasOwn(FILE_KINDS, name) ? FILE_KINDS[name] : undefined

  if (file === 'read_folder' && kind === 'read') return { kind: file, path: realPath }
  if (file === 'save_folder' && kind === 'edit') return { kind: file, path: realPath }
  if (name !== 'WebFetch' || kind !== 'fetch') return
  const raw = (toolCall.rawInput as { url?: unknown } | null | undefined)?.url
  const url = typeof raw === 'string' ? httpUrl(raw) : undefined

  return url && { kind: 'open_site', host: normalizeHostname(url.hostname) }
}

// What a Bot reads by itself as its rules; the rest of them live in hidden folders, never allowed.
const INSTRUCTIONS = /(?:^|[\\/])(?:claude(?:\.local)?|agents?(?:\.override)?|gemini|hermes)\.md$/iu

export const savesInstructions = (action: NativeAction): boolean =>
  action.kind === 'save_folder' && INSTRUCTIONS.test(action.path ?? '')

export function allowsAction(permission: AutomationAction, action: NativeAction): boolean {
  if (permission.kind !== action.kind) return false
  if (action.kind === 'open_site')
    return permission.target === action.host && !isPrivateOrLocalHostname(action.host)
  // `relativeFile` also takes a relative path, which says nothing about where it really is.
  if (!action.path || !workspaceRoot(action.path)) return false
  if (savesInstructions(action)) return false
  const inside = relativeFile(permission.target, action.path)

  return inside !== undefined && !hidden(inside) && !credentialTarget([action.path], '/')
}

/** The narrowest permission that covers one call: its own folder or site, or none that may be given. */
export function actionTarget(action: NativeAction): AutomationAction | undefined {
  const raw = action.kind === 'open_site' ? action.host : action.path?.replace(/[\\/][^\\/]*$/u, '')
  const target = raw && parseTarget(action.kind, raw)
  const permission = target ? { kind: action.kind, target } : undefined

  return permission && allowsAction(permission, action) ? permission : undefined
}

/** Which instructions a fire was written from: queued with it, and compared when it runs. */
export const instructionsDigest = (messageTemplate: string): string =>
  createHash('sha256').update(messageTemplate).digest('hex')

/** What a permission was given for: other instructions, Bot or computer ask the owner again. */
export const permissionBasis = (automation: {
  messageTemplate: string
  targetSessionId: string
  runtimeId: string
}): string =>
  createHash('sha256')
    .update(
      JSON.stringify([
        automation.messageTemplate,
        automation.targetSessionId,
        automation.runtimeId,
      ]),
    )
    .digest('hex')
