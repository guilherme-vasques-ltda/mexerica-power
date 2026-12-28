// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Opens on the person's computer a file their Chrome downloaded. The Bot only names it: which file
// that is comes from the extension, and the Desktop app looks for it and decides whether to open it.
import { z } from 'zod'

import { toolError } from '@/lib/mcp/protocol'

import { callChrome } from './hold'
import { defaults, sessionOf } from './session-of'

import type { ToolResult } from '@/lib/mcp/protocol'
import type { Call } from './session-of'

const downloadsSchema = z.object({
  downloads: z.array(
    z.object({
      name: z.string(),
      state: z.string(),
      bytes: z.number().optional(),
      path: z.string().optional(),
    }),
  ),
})

const REFUSED: Record<string, string> = {
  not_found:
    'The file is not where Chrome saves downloads any more, or it changed. Nothing was opened. Tell the person its name so they can look for it.',
  not_allowed:
    'Nothing was opened. Only documents, pictures, sound and video are opened this way. Tell the person the file was downloaded and that they can open it themselves.',
  failed: 'The computer has no app that opens this file, or the app failed. Tell the person.',
}
const NO_SESSION =
  "Nothing was opened: this needs Skyberga open on the person's computer for this request, in an updated Mexerica. The file is saved. Tell the person its name."

export async function openDownload(
  call: Call,
  { file, linkId }: { file: string; linkId?: string },
  deps = { ...defaults, chrome: callChrome },
): Promise<ToolResult> {
  const listed = await deps.chrome({
    ...call,
    agentName: 'Mexerica',
    op: 'list_downloads',
    params: {},
    ...(linkId ? { linkId } : {}),
  })

  if (!listed.ok) {
    return toolError(
      listed.code ? `${listed.error} (${listed.code})` : 'Chrome did not list its downloads.',
    )
  }
  const { downloads } = downloadsSchema.catch({ downloads: [] }).parse(listed.data)
  const found = downloads.findLast(({ name }) => name === file)

  if (!found) return toolError('No download with that `file` name. Use `list_downloads` first.')
  if (found.state !== 'completed' || found.bytes === undefined) {
    return toolError('That download is not complete. Check it with `list_downloads`.')
  }
  const session = await sessionOf(call, 'openDownload', deps)

  if (!session || session === 'unreachable') return toolError(NO_SESSION)
  const { name, bytes, path = null } = found
  const answer = await session.link
    .request('open-download', { grant: session.grant, file: { name, bytes, path } })
    .catch(() => 'unknown')

  if (answer === 'opened') {
    return {
      content: [{ type: 'text', text: 'Opened on the computer, in front of the person.' }],
      structuredContent: { ok: true, op: 'open_download' },
    }
  }
  if (answer === 'unknown') {
    return toolError('The computer did not answer. The file may have opened: do not try again.')
  }

  return toolError(
    REFUSED[String(answer)] ?? 'Nothing was opened: Skyberga is paused, ended or may not act now.',
  )
}
