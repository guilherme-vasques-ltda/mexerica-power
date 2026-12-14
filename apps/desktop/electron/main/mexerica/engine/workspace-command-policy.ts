import { createHash } from 'node:crypto'
import { types } from 'node:util'

import type { WorkspaceEditInput } from './workspace-edit-policy.ts'

export type WorkspaceCommandInput = Readonly<{
  scope: WorkspaceEditInput['scope']
  command: string
  shell: 'bash' | 'powershell'
  timeoutMs: number
  readExternal: boolean
}>

export type WorkspaceCommandDecision =
  { decision: 'refuse' } | { decision: 'allow' | 'ask'; hash: string; git: boolean }

const maxCommandChars = 1000
const maxTimeoutMs = 2 ** 31 - 1
const unsafeDisplay = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u
const gitMention = /(?:^|[^\p{L}\p{N}_.-])git(?:\.(?:exe|cmd|bat))?(?=$|[^\p{L}\p{N}_.-])/iu
const scopeId = /^[a-zA-Z0-9_-]{1,128}$/u
const folderId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u
const sha256 = /^[a-f0-9]{64}$/u
const scopeIds = [
  'owner',
  'actor',
  'team',
  'chat',
  'turn',
  'device',
  'deviceOwner',
  'requestId',
] as const
const scopeFields = [...scopeIds, 'folder', 'offerHash', 'mode', 'turnOrigin'] as const

function hasDataKeys<K extends string>(
  value: unknown,
  keys: readonly K[],
): value is Record<K, unknown> {
  if (typeof value !== 'object' || value === null || types.isProxy(value)) return false
  const prototype: unknown = Object.getPrototypeOf(value)

  return (
    (prototype === Object.prototype || prototype === null) &&
    Reflect.ownKeys(value).length === keys.length &&
    keys.every((key) => Object.hasOwn(Object.getOwnPropertyDescriptor(value, key) ?? {}, 'value'))
  )
}

function validScope(scope: unknown): scope is WorkspaceCommandInput['scope'] {
  return (
    hasDataKeys(scope, scopeFields) &&
    scopeIds.every((key) => typeof scope[key] === 'string' && scopeId.test(scope[key])) &&
    typeof scope.folder === 'string' &&
    folderId.test(scope.folder) &&
    typeof scope.offerHash === 'string' &&
    sha256.test(scope.offerHash) &&
    (scope.mode === 'automatic' || scope.mode === 'full-access') &&
    (scope.turnOrigin === 'owner' || scope.turnOrigin === 'other')
  )
}

function validCommand(command: unknown): command is string {
  return (
    typeof command === 'string' &&
    command.length <= maxCommandChars &&
    /\S/u.test(command) &&
    !unsafeDisplay.test(command)
  )
}

function validRequest(input: unknown): input is WorkspaceCommandInput {
  if (!hasDataKeys(input, ['scope', 'command', 'shell', 'timeoutMs', 'readExternal'])) return false
  const { scope, command, shell, timeoutMs, readExternal } = input

  return (
    validScope(scope) &&
    scope.actor === scope.owner &&
    scope.deviceOwner === scope.owner &&
    validCommand(command) &&
    (shell === 'bash' || shell === 'powershell') &&
    typeof timeoutMs === 'number' &&
    Number.isInteger(timeoutMs) &&
    timeoutMs >= 1 &&
    timeoutMs <= maxTimeoutMs &&
    typeof readExternal === 'boolean'
  )
}

export function evaluateWorkspaceCommand(input: WorkspaceCommandInput): WorkspaceCommandDecision {
  if (!validRequest(input)) return { decision: 'refuse' }
  const { scope, command, shell, timeoutMs, readExternal } = input

  const decision =
    scope.mode === 'full-access' && scope.turnOrigin === 'owner' && !readExternal ? 'allow' : 'ask'
  const binding = JSON.stringify([
    'mexerica-workspace-command-v1',
    scopeFields.map((key) => scope[key]),
    command,
    shell,
    timeoutMs,
    readExternal,
  ])
  const hash = createHash('sha256').update(binding).digest('hex')

  return { decision, hash, git: gitMention.test(command) }
}
