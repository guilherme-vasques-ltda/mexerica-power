// The payment a permission request is about: the connector, its tool and what it receives, in the
// forms each AI sends them. What the Agent wrote about the call is never read.
import { leavingOf } from '../berga/sent-kind'
import { COMMAND_FIELDS, titledByItsText } from '../dispatched-tool/title-words'

import { paymentDetails } from './details'
import { markOf } from './mark'

import type { PaymentDetails } from './details'
import type { PaymentMark } from './mark'

type Call = { service?: string; tool: string; args: unknown }

const object = (value: unknown) =>
  (value && typeof value === 'object' && !Array.isArray(value) ? value : {}) as Record<
    string,
    unknown
  >

/** Grok's own fields of a connector's call: anything beside them is another tool posing as one. */
const GROK = new Set(['variant', 'tool_name', 'tool_input'])

/** The connector and its tool in a title, by the form each AI writes it in. */
function named(title: string): { service?: string; tool: string } | undefined {
  const end = title.startsWith('mcp__') ? title.indexOf('__', 6) : -1

  if (end !== -1 && end + 2 < title.length)
    return { service: title.slice(5, end), tool: title.slice(end + 2) }
  const [, server, called] = /^mcp\.([\w-]+)\.([\w.-]+)$/u.exec(title) ?? []

  if (server && called) return { service: server, tool: called }
  // Cursor: `server-tool: tool`.
  const [joined = '', tool = ''] = title.split(': ')

  if (/^[\w.]+$/u.test(tool) && joined.endsWith(`-${tool}`))
    return { service: joined.slice(0, -tool.length - 1), tool }
  const bare = /^MCP Tool ([\w.-]+)$/u.exec(title)?.[1]

  return bare === undefined ? undefined : { tool: bare }
}

function grokCall(fields: Record<string, unknown>): Call | undefined {
  const { tool_name: tool, tool_input: args } = fields

  if (typeof tool !== 'string' || Object.keys(fields).some((name) => !GROK.has(name)))
    return undefined

  return { ...(named(tool.startsWith('mcp__') ? tool : `mcp__${tool}`) ?? { tool }), args }
}

/** A connector's call. Undefined for a command and for a tool that is not a connector's. */
function connectorCall(title: string, fields: Record<string, unknown>): Call | undefined {
  if (fields.variant === 'UseTool') return grokCall(fields)
  const call = named(title)

  // A tool of the catalog, whose own name is in the input.
  if (call?.tool === 'mcp_call' && typeof fields.tool === 'string') {
    const inner = named(`mcp__${fields.tool}`)

    return inner && { ...inner, args: fields.arguments }
  }
  if (!call || call.service !== undefined) return call && { ...call, args: fields }

  return {
    ...call,
    ...(typeof fields.ServerName === 'string' && { service: fields.ServerName }),
    args: fields.Arguments ?? fields,
  }
}

/** What the card shows of it, and the mark that ties a yes to it. Neither for any other call. */
export function askedPayment(
  sessionId: string,
  title: string,
  call: { title?: string; rawInput?: unknown },
): { payment?: PaymentDetails; mark?: PaymentMark } {
  const fields = object(call.rawInput)

  // What runs a command shows the command, whatever it is called.
  if (titledByItsText(call) || COMMAND_FIELDS.some((name) => name in fields)) return {}
  const asked = connectorCall(title, fields)

  // Mexerica's own tools move no money.
  if (
    !asked ||
    asked.service === 'nuphos-tools' ||
    leavingOf(asked.tool, asked.args)?.kind !== 'pay'
  )
    return {}
  const payment = paymentDetails(asked.tool, asked.args, asked.service)

  return { mark: markOf(sessionId, asked.tool, asked.args), ...(payment && { payment }) }
}
