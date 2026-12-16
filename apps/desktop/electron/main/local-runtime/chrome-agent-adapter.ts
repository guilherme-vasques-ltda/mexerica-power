import { isChromeTool, validChromeArgs } from '../../../src/mexerica/chrome-agent/arguments.ts'

import { failed } from './cua-host.ts'

import type { ChromeBridge } from '../mexerica/chrome-agent/bridge.ts'
import type { CuaCall, CuaToolResult } from './cua-host.ts'

export async function runChromeTool(
  bridge: ChromeBridge | undefined,
  call: CuaCall,
  signal: AbortSignal,
  gate: () => boolean,
): Promise<CuaToolResult> {
  if (
    !isChromeTool(call.tool) ||
    call.code !== undefined ||
    !validChromeArgs(call.tool, call.arguments === undefined ? {} : call.arguments)
  )
    return failed('Invalid Chrome tool arguments.')
  const session = bridge?.session

  if (call.tool === 'chrome_stop') {
    session?.stopFor(call.session)

    return { content: [{ type: 'text', text: 'Chrome control stopped.' }] }
  }
  if (!session)
    return failed('Chrome profile unavailable. Connect the Mexerica Chrome extension locally.')
  const result = await session.command(call.tool, call, signal, gate)

  if (!result.ok) return failed(`Chrome profile: ${result.code}`)
  const data = call.tool === 'chrome_read' ? { untrustedWebContent: result.data } : result.data

  return { content: [{ type: 'text', text: JSON.stringify(data ?? { ok: true }) }] }
}
