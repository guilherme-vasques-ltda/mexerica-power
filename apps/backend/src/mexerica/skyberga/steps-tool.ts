// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint max-lines: ["error", 348] -- The tool, what it takes and how a call runs are read in one place. */
import { randomUUID } from 'node:crypto'

import { toolError } from '@/lib/mcp/protocol'
import { endOf, missingReport, noSession, reportOf, stepResult } from './step-report'
import type { Closed } from './session-status'
import { STEPS_DESCRIPTION } from './steps-tool-description'
import { isWorkId, replacementProblem } from './steps-request'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { SkybergaGrant } from '../../../../../packages/skyberga/src/v1.3.ts'

export { onlyAsksForWork } from './steps-request'

const MAX_STEPS = 20
const ANSWER_MS = 40_000
const AGAIN_MS = 1500
const TRIES = 8
const NEWER_ACTIONS = new Set<unknown>(['double_click', 'drag', 'menu'])
const FILE_ACTIONS = new Set<unknown>(['move_file'])
const FILE_TEXT_ACTIONS = new Set<unknown>(['find_files', 'read_file', 'write_file'])
const SETTING_ACTIONS = new Set<unknown>(['mac_setting'])
const WINDOW_ACTIONS = new Set<unknown>(['switch_window'])

export const stepsToolDefinition = {
  name: 'skyberga_steps',
  description: STEPS_DESCRIPTION,
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      steps: {
        type: 'array',
        maxItems: MAX_STEPS,
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['action'],
          properties: {
            action: {
              type: 'string',
              enum: [
                'open_app',
                'switch_app',
                'switch_window',
                'open_url',
                'click',
                'double_click',
                'right_click',
                'drag',
                'type',
                'scroll',
                'keys',
                'menu',
                'window_scroll',
                'move_file',
                'find_files',
                'read_file',
                'write_file',
                'mac_setting',
              ],
              description:
                'click, double_click, right_click, drag, type and scroll act on the control named by role ' +
                'and label. drag drops it on the one named by to_role and to_label.',
            },
            role: { type: 'string', description: 'For a control, e.g. AXButton or AXTextField.' },
            label: {
              type: 'string',
              description:
                'The name of the control. Leave it out to type in the only field with no name, ' +
                'such as the body of a note (AXTextArea).',
            },
            text: {
              type: 'string',
              description:
                "For type. Keep the person's wording and identifiers intact. Do not abbreviate or " +
                'drop details to fit a field. Only an AXTextArea takes line breaks. For write_file: all the file says.',
            },
            replace: {
              type: 'boolean',
              description:
                'For type in a field that already has text: true makes text the whole of it, in one step, with no selecting or ' +
                'deleting first. Give all the field should say, with what stays kept exactly as screen shows it. ' +
                'Look at the field first: target_changed there means it does not say what the last screen showed, and nothing was ' +
                'written, so read the new screen and try once more. invalid_request means it holds more text than screen can show, or ' +
                '[redacted] text that would go: nothing was written, so change only the part that was asked another way. ' +
                'Leave it out to add to the text, and for a name in the window that saves a file on Mac.',
            },
            keys: { type: 'string', description: 'For keys: one press: return, cmd+n, opt+right.' },
            menu: {
              type: 'string',
              description:
                'For menu: an item of the menu bar of the app in front, by its names in the ' +
                'language of the computer, like File > New Note. It does not need to be open.',
            },
            to_role: {
              type: 'string',
              description: 'For drag: the role of the control to drop on.',
            },
            to_label: { type: 'string', description: 'For drag: its name.' },
            from: {
              type: 'string',
              description:
                'For move_file: the file or folder, in Desktop, Documents or Downloads, with its ' +
                'extension, like Desktop/old name.txt. For read_file: the text file, the same way.',
            },
            setting: {
              type: 'string',
              enum: ['dark_mode', 'dock_hidden', 'volume', 'muted'],
              description: 'For mac_setting, the only settings there are.',
            },
            value: {
              type: 'string',
              description:
                'For mac_setting: on or off. For volume: up, down or a number from 0 to 100.',
            },
            name: {
              type: 'string',
              description: 'For find_files: words of the name of the file or folder.',
            },
            app: { type: 'string', description: 'For open_app and switch_app.' },
            window: {
              type: 'string',
              description:
                'For switch_window: another open window of the app in front, by its title, or its place in a browser, as screen.windows gives it.',
            },
            url: { type: 'string', description: 'For open_url: an http or https address.' },
            direction: { type: 'string', enum: ['up', 'down'] },
            amount: { type: 'integer', minimum: 1, maximum: 10 },
            until_stopped: {
              type: 'boolean',
              description: 'For window_scroll: goes on until the person stops it or the page ends.',
            },
            ends: {
              type: 'string',
              enum: ['send', 'delete'],
              description:
                'send: this step sends something to someone, or pays. delete: it deletes, also to the Trash.',
            },
            what: {
              type: 'string',
              enum: ['form', 'message', 'note', 'file', 'other'],
              description:
                'With ends, or on the step that saves: what it is. form only for the fields of a ' +
                'page, also on the return that sends them or that searches, never for a message. ' +
                'Keep the fields and button of a stable form in one call.',
            },
            to: {
              type: 'string',
              description:
                'For move_file, the new path, like Documents/new name.txt: folders on the way are made. ' +
                'For write_file, the same, ending in .txt or .md. ' +
                'For a save, the exact file or note name. For a delete, the name of what is deleted. ' +
                'For a payment, how much and to whom, in the language of the person. For a send, the person or group, ' +
                'never the site, app or team. Required for ' +
                'every send that is not a form in a page: it only goes out when the title or ' +
                'heading of the window shows exactly this name, with # when it has one. ' +
                'Never the message text, and never a guess.',
            },
          },
        },
      },
      work: { type: 'string', description: 'The id of work still running, to wait for it.' },
      device: { type: 'string' },
    },
  },
}

export function stepActions(
  pointer: boolean,
  files = false,
  settings = false,
  windows = false,
  fileTexts = false,
) {
  const actions = stepsToolDefinition.inputSchema.properties.steps.items.properties.action.enum

  return actions.filter(
    (action) =>
      (pointer || !NEWER_ACTIONS.has(action)) &&
      (files || !FILE_ACTIONS.has(action)) &&
      (fileTexts || !FILE_TEXT_ACTIONS.has(action)) &&
      (settings || !SETTING_ACTIONS.has(action)) &&
      (windows || !WINDOW_ACTIONS.has(action)),
  )
}

type Device = {
  grant?: SkybergaGrant
  steps: boolean
  stepResult?: boolean
  pointer?: boolean
  files?: boolean
  fileTexts?: boolean
  settings?: boolean
  windows?: boolean
  /** In the Windows preview, and in a field of a Mac. */
  replaceText?: boolean
  replaceField?: boolean
  request: (op: string, fields?: Record<string, unknown>) => Promise<unknown>
}
type Params = {
  raw: Record<string, unknown>
  ctx: PreviewToolContext
  enabled: () => boolean
  /** Undefined when the computer is not connected, null when it has no session to work in. */
  resolveLink: (
    ctx: PreviewToolContext,
    device: string | undefined,
    closed?: Closed,
  ) => Promise<Device | null | undefined>
  open?: (...to: Parameters<Params['resolveLink']>) => Promise<Pick<Device, 'request'> | null>
  mark: (ctx: PreviewToolContext, turnId: string) => Promise<void>
  now?: () => number
  wait?: (ms: number) => Promise<unknown>
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export async function handleSkybergaSteps(params: Params) {
  const { raw, ctx, enabled, resolveLink, open, mark, now = Date.now, wait = pause } = params
  const { device, work, steps = [], ...rest } = raw
  const turnId = ctx.turnKey

  if (!enabled() || !turnId || ctx.turnOrigin !== 'user' || ctx.turnHuman !== true)
    return toolError('policy_denied')
  if (
    Object.keys(rest).length > 0 ||
    (device !== undefined && typeof device !== 'string') ||
    (work !== undefined && (!isWorkId(work) || 'steps' in raw)) ||
    !Array.isArray(steps) ||
    steps.length > MAX_STEPS
  )
    return toolError('invalid_command')
  const asked = now()
  const deadline = asked + ANSWER_MS
  let id = work as string | undefined
  let notify: (() => Promise<unknown>) | undefined

  /** Only for what repeats no step. */
  async function again<T>(ask: () => Promise<T>): Promise<T> {
    for (let left = TRIES; ; left--) {
      try {
        return await ask()
      } catch (error) {
        if (left === 0 || now() >= deadline) throw error
        await wait(AGAIN_MS)
      }
    }
  }

  try {
    let shut: unknown
    const link = await again(async () => {
      const found = await resolveLink(ctx, device, (reply) => {
        shut = reply
      })

      if (found === undefined) throw new Error('The computer is not connected')
      const paused = !found && work !== undefined ? await open?.(ctx, device) : null

      return found ?? (paused && { steps: true, request: paused.request })
    })
    let lost = false
    let first: ReturnType<typeof reportOf> = null

    if (!link) return work ? missingReport() : noSession(shut)
    if (!link.steps)
      return toolError('This computer needs a newer Mexerica to do several steps at once.')
    if (!link.pointer && steps.some((step) => NEWER_ACTIONS.has(step?.action)))
      return toolError(
        'Nothing ran. This computer does not support double_click, drag or menu. Use the other actions.',
      )
    const replacement = replacementProblem(steps, link.replaceText || link.replaceField)

    if (replacement) return toolError(replacement)
    if (!link.files && steps.some((step) => FILE_ACTIONS.has(step?.action)))
      return toolError(
        'Nothing ran. This computer does not support move_file. Use the other actions.',
      )
    if (!link.fileTexts && steps.some((step) => FILE_TEXT_ACTIONS.has(step?.action)))
      return toolError(
        'Nothing ran. This computer does not support find_files, read_file and write_file. Use the other actions.',
      )
    if (!link.settings && steps.some((step) => SETTING_ACTIONS.has(step?.action)))
      return toolError(
        'Nothing ran. Skyberga cannot change settings on this computer. Tell the person this one is theirs to change.',
      )
    if (!link.windows && steps.some((step) => WINDOW_ACTIONS.has(step?.action)))
      return toolError(
        'Nothing ran. This computer does not support switch_window. Use the other actions.',
      )
    await mark(ctx, turnId)
    if (id === undefined) {
      const workId = randomUUID()

      id = workId
      if (link.stepResult && steps.length && ctx.turnHuman && ctx.callerTurnKey === turnId)
        notify = () =>
          link
            .request('steps-result', { grant: link.grant, turnId, work: workId })
            .catch(() => undefined)
      const started = await link
        .request('steps', {
          grant: link.grant,
          turnId,
          work: id,
          steps,
          asked,
          wait: 1,
          ...(notify && { stepResult: 1 }),
        })
        .catch(() => {
          lost = true
        })

      if (!lost && !reportOf(started)) return toolError('invalid_command')
      first = endOf(started)
    }
    for (;;) {
      const report =
        first ?? reportOf(await again(() => link.request('steps-wait', { work: id, turnId })))

      if (!report && lost) throw new Error('Nobody knows whether the steps started')
      if (!report) return work || steps.length ? missingReport() : toolError('policy_denied')
      if (report.status === 'running' || report.status === 'paused') {
        if (now() < deadline) continue
        void notify?.()
      }

      return stepResult(report)
    }
  } catch {
    // The steps may be running: starting them again could send something twice.
    if (!id) return toolError('comm_error: this call did not start any steps.')
    if (notify) {
      await notify()

      return toolError(
        'unreachable: the steps may have run. Never restart them or call another tool. ' +
          'Tell the person in their language that the answer was lost and you will not repeat the steps. ' +
          'If available, Skyberga shows the result under their request.',
      )
    }

    return {
      ...toolError(
        `comm_error: the steps may have run. Ask only with {"work":"${id}"}. Never restart them.`,
      ),
      structuredContent: { status: 'unreachable', work: id },
    }
  }
}
