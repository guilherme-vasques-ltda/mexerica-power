import { z } from 'zod'

import { wrapUntrustedBrowserData } from '@/mexerica/chrome-extension/protocol'

import type { ToolResult } from '@/lib/mcp/protocol'

export const structuredActions = ['status', 'look', 'act', 'verify', 'handoff', 'stop'] as const
type Action = (typeof structuredActions)[number]
export const isStructured = (action: unknown): action is Action =>
  structuredActions.some((name) => action === name)

const ref = z.string().regex(/^e[1-9]\d{0,7}$/)
const step = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('click'), ref }),
  z.strictObject({ kind: z.literal('fill'), ref, text: z.string().min(1).max(500) }),
  z.strictObject({ kind: z.literal('select'), ref, text: z.string().min(1).max(500) }),
  z.strictObject({
    kind: z.literal('scroll'),
    deltaY: z
      .int()
      .min(-2000)
      .max(2000)
      .refine((n) => n !== 0),
  }),
])
const optionalDevice = { device: z.string().min(1).optional() }
const target = { ...optionalDevice, tab: z.int().positive() }
const revision = z.uuid()
const request = z.discriminatedUnion('action', [
  z.strictObject({ ...optionalDevice, action: z.literal('status') }),
  z.strictObject({ ...target, action: z.literal('look'), since: revision.optional() }),
  z.strictObject({
    ...target,
    action: z.literal('act'),
    revision,
    steps: z
      .array(step)
      .min(1)
      .max(5)
      .refine((steps) => steps.slice(0, -1).every((s) => s.kind !== 'click')),
  }),
  z.strictObject({
    ...target,
    action: z.literal('verify'),
    expected: z.string().trim().min(1).max(160),
  }),
  z.strictObject({ ...target, action: z.literal('handoff') }),
  z.strictObject({ ...target, action: z.literal('stop') }),
])

export const structuredProblem = (args: unknown) =>
  request.safeParse(args).success
    ? undefined
    : 'Invalid browser action. Use a tab from this conversation, a current look revision and 1–5 valid steps for act (click last), or visible expected text for verify.'

/** Older Desktops capture the screen for any unknown action with a valid tab. Keep
 * the target out of that field so an old device refuses the whole operation. */
export function structuredFrame(raw: unknown) {
  const { device: _device, ...args } = request.parse(raw)

  if (args.action === 'status') return args
  const { tab, ...payload } = args

  return { ...payload, structuredTab: tab }
}

/** Keep page data, proposed form text and verification details out of saved cards. */
export function browserCard(args: Record<string, unknown>) {
  const { action, url } = args
  const destination =
    (action === 'open' || action === 'navigate') && typeof url === 'string' ? URL.parse(url) : null

  return {
    action,
    ...(destination && ['https:', 'http:'].includes(destination.protocol)
      ? { url: destination.origin }
      : {}),
  }
}

export function pageResult(action: unknown, result: ToolResult): ToolResult {
  if ((action !== 'look' && action !== 'verify') || result.isError) return result

  return {
    ...result,
    content: result.content.map((item) =>
      item.type === 'text'
        ? { ...item, text: wrapUntrustedBrowserData(`local_browser.${action}`, item.text) }
        : item,
    ),
  }
}

export const actionProperties = {
  since: {
    type: 'string',
    description: 'For look, request changes since the last revision on this page and turn.',
  },
  revision: {
    type: 'string',
    description: 'For act, the latest revision from look. Consumed once.',
  },
  expected: {
    type: 'string',
    minLength: 1,
    maxLength: 160,
    description: 'For verify, an exact visible confirmation to check.',
  },
  steps: {
    type: 'array',
    minItems: 1,
    maxItems: 5,
    description:
      'For act. Use refs from look for click, fill and select. Click only as the last step. Scroll takes only deltaY.',
    items: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: ['click', 'fill', 'select', 'scroll'] },
        ref: { type: 'string', description: 'Visible control reference from look, such as e2.' },
        text: {
          type: 'string',
          minLength: 1,
          maxLength: 500,
          description:
            'Public text to fill, or the exact visible option to select. Never credentials or private details.',
        },
        deltaY: {
          type: 'integer',
          minimum: -2000,
          maximum: 2000,
          description: 'Vertical scroll in pixels, positive for down.',
        },
      },
      required: ['kind'],
      additionalProperties: false,
    },
  },
}
