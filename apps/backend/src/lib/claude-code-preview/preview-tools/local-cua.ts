// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// `local_cua` drives Computer Use on the owner's computer from any runtime: a tool of
// the Cua Driver that Nuphos Desktop and the CLI bundle, or JavaScript in the
// Codex App's own `cua_repl` where that App is installed. Desktop relays one
// call per device tunnel stream, the way `local_exec` relays a command. A
// prompt asking before it touches an app becomes an approval card that parks
// the turn like any other decision, so a cloud runtime gets the same consent as
// a local Codex turn.
import { defaultCuaPolicy, guardedCuaHandler } from '@/mexerica/computer-use/cua-guard-tool'
import {
  NATIVE_CUA_GUIDE,
  nativeCuaCapability,
  nativeCuaRefusal,
  safeCuaInput,
} from '@/mexerica/computer-use/native-cua'
import { CUA_POLICY_NOTE } from '@/mexerica/cua-policy-note'

import { defaultDeviceToolDeps } from './device-tool'
import { approvedFirst } from './local-cua-approval'

import type { PreviewToolContext, PreviewToolModule } from '../preview-tool-context'
import type { DeviceTool, DeviceToolDeps } from './device-tool'
import type { CuaPolicyDeps } from '@/mexerica/computer-use/cua-guard-tool'

export type LocalCuaDeps = DeviceToolDeps & { cuaPolicy?: CuaPolicyDeps }

type Args = {
  tool?: string
  arguments?: Record<string, unknown>
  code?: string
  title?: string
  timeout_ms?: number
  device?: string
}

const given = (value: unknown): value is string => typeof value === 'string' && value.trim() !== ''

const READ_ONLY = new Set([
  'get_guide',
  'chrome_read',
  'chrome_list_tabs',
  'list_apps',
  'get_window_state',
  'screenshot',
  'capture',
  'get_state',
  'list_windows',
  'read',
])

// Only known tool names belong in the audit. An unknown name can itself contain user data.
const AUDIT_ACTIONS = new Map([
  ['click', 'input'],
  ['type_text', 'input'],
  ['press_key', 'input'],
  ['scroll', 'input'],
  ['drag', 'input'],
  ['launch_app', 'app'],
  ['get_browser_state', 'browser'],
  ['browser_click', 'browser'],
  ['browser_type', 'browser'],
  ['browser_navigate', 'browser'],
  ['browser_cdp', 'browser'],
  ['run_steps', 'batch'],
  ['run_script', 'script'],
])

function auditCua(raw: Record<string, unknown>): string {
  const { tool, arguments: input, code } = raw as Args

  if (!given(tool))
    return `[computer-use] tool=js category=script target=redacted${auditLength(code)}`
  const category = READ_ONLY.has(tool) ? 'observation' : (AUDIT_ACTIONS.get(tool) ?? 'other')
  const name = category === 'other' ? 'unknown' : tool
  const text = tool === 'type_text' || tool === 'browser_type' ? input?.text : undefined

  const size = auditLength(tool === 'run_script' ? input?.script : text)

  return `[computer-use] tool=${name} category=${category} target=redacted${size}`
}

function auditLength(value: unknown): string {
  if (typeof value !== 'string') return ''
  let characters = 0

  for (const _character of value) characters++

  return ` characters=${String(characters)}`
}

const cuaTool: DeviceTool = {
  name: 'local_cua',
  label: 'Computer Use',
  purpose: 'cua',
  invalid: (raw) => {
    const { tool, code } = raw as Args

    if ([tool, code].filter(given).length !== 1) return 'Pass either tool or code.'

    return nativeCuaRefusal(tool, raw.arguments)
  },
  frame: (raw, ctx) => {
    const args = raw as Args

    if (given(args.tool))
      return {
        tool: args.tool,
        arguments: args.arguments ?? {},
        ...(nativeCuaCapability(args.tool) ? { team: ctx.teamId } : {}),
      }

    return {
      code: args.code,
      ...(args.title ? { title: args.title } : {}),
      ...(args.timeout_ms ? { timeoutMs: args.timeout_ms } : {}),
    }
  },
  audit: (raw) =>
    nativeCuaCapability(raw.tool)
      ? '[computer-use] ' + String(raw.tool) + ' [REDACTED]'
      : auditCua(raw),
  publishedInput: safeCuaInput,
  privateOutput: (raw) => Boolean(nativeCuaCapability(raw.tool)),
  accessKind: (raw) => {
    const { tool, code } = raw as Args

    if (tool === 'chrome_stop') return undefined
    if (code) return 'apps'
    if (!tool) return 'apps'

    return READ_ONLY.has(tool) ? 'screen' : 'apps'
  },
  errorReason: 'computer_use_error',
  noDevice:
    'No local device is usable in this conversation. Either no computer is selected in its credential selector, or the selected one is offline: Nuphos Desktop must be open and signed in on it, with local exec allowed. list_credentials shows which.',
  unsupported:
    'The device disconnected or does not support Computer Use (it needs Nuphos Desktop on a Mac or a Windows computer, or the Nuphos CLI on a Mac).',
}

const definition = {
  name: 'local_cua',
  description:
    "Control native apps and browsers on the user's Mac or Windows computer with Computer Use: read UI state, take screenshots, click, type. " +
    'Pass `tool` and `arguments` to call one tool of the Cua Driver built into Nuphos on that device. ' +
    'Start with `get_guide` (no arguments) for the workflow and tool list, then e.g. `list_apps`, `get_window_state` {pid, window_id}, `click`, `type_text`, `press_key`; `run_steps` batches several actions in one call. ' +
    "Pass `code` instead only to run JavaScript in the ChatGPT/Codex App's `cua_repl` when that App is installed there; start with `await cua.getState()`, whose result documents its API. " +
    'It needs the same access to the device as local_exec. ' +
    'On a Mac, macOS asks the user once to grant Nuphos Screen Recording and Accessibility; an approval the user denies returns an error. ' +
    'A Nuphos too old to bundle the Cua Driver answers a `tool` call as if no code was given (usually that Computer Use is not installed) or cannot serve it at all; then ask the user to update Nuphos. ' +
    'Prefer local_exec, a CLI, or an API when one can do the job, and your own native Computer Use tool when you have one; use this only for work that needs the GUI. ' +
    NATIVE_CUA_GUIDE +
    CUA_POLICY_NOTE,
  inputSchema: {
    type: 'object',
    properties: {
      tool: { type: 'string', description: 'Cua Driver tool to call, e.g. get_guide or click.' },
      arguments: { type: 'object', description: "The tool's arguments." },
      code: {
        type: 'string',
        description: 'Instead of tool: JavaScript for the Codex App’s initialized `cua` API.',
      },
      title: {
        type: 'string',
        maxLength: 80,
        description: 'With code: short description of what the code does.',
      },
      timeout_ms: {
        type: 'integer',
        minimum: 1,
        description: 'With code: execution timeout; defaults to 30000.',
      },
      device: {
        type: 'string',
        description:
          'deviceId to run on. Omit it when only one device is available; otherwise the error lists the current device ids.',
      },
    },
    additionalProperties: false,
  },
}

export function createLocalCuaHandler(ctx: PreviewToolContext, deps?: LocalCuaDeps) {
  return guardedCuaHandler(
    ctx,
    cuaTool,
    deps ?? defaultDeviceToolDeps,
    deps?.cuaPolicy ?? defaultCuaPolicy,
  )
}

export const localCuaToolModule: PreviewToolModule = approvedFirst(
  {
    definitions: [definition],
    handlers: (ctx) => ({ local_cua: createLocalCuaHandler(ctx) }),
  },
  ['local_cua'],
)
