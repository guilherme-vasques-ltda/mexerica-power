// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { z } from 'zod'

import { toolInputJsonSchema } from '@/lib/claude-code-preview/preview-tools/ai-sdk-adapter'
import { toolError, toolResult } from '@/lib/mcp/protocol'

import { readDocumentPage, searchDocumentSegments } from './store'
import { defaultDocStoreDeps } from './store-auth'

import type { DocAccessScope, DocTextStoreDeps } from './store-auth'
import type {
  PreviewToolContext,
  PreviewToolModule,
} from '@/lib/claude-code-preview/preview-tool-context'
import type { ToolResult } from '@/lib/mcp/protocol'

const readDocSchema = z
  .object({
    label: z
      .string()
      .max(200)
      .optional()
      .describe('Short 5-12 word description of why you are reading this document.'),
    ref: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .describe('Document reference (docId or <groupId>:<itemId>) shown in the turn context.'),
    segment: z
      .number()
      .int()
      .min(1)
      .max(10_000)
      .optional()
      .describe('1-based page, sheet, slide, or section index to read from (default 1).'),
    find: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .optional()
      .describe('Optional case- and accent-insensitive search query inside the document.'),
  })
  .strict()

export async function executeReadDocument(
  scope: DocAccessScope,
  rawArgs: unknown,
  deps: DocTextStoreDeps = defaultDocStoreDeps(),
): Promise<ToolResult> {
  if (!deps.settings().enabled) {
    return toolError('Direct document reading is currently disabled.')
  }
  const parsed = readDocSchema.safeParse(rawArgs)

  if (!parsed.success) return toolError(parsed.error.message)
  const { ref, segment, find } = parsed.data

  if (find !== undefined) {
    const found = await searchDocumentSegments(scope, ref, find, deps)

    if (!found) return toolError('Document not found or inaccessible in this conversation.')

    return toolResult(found)
  }

  const page = await readDocumentPage(scope, ref, segment ?? 1, deps)

  if (!page) return toolError('Document not found or inaccessible in this conversation.')

  return toolResult(page)
}

export function docTextToolModule(
  _ctx?: PreviewToolContext,
  deps?: DocTextStoreDeps,
): PreviewToolModule {
  return {
    definitions: [
      {
        name: 'read_document',
        description:
          'Read pages, sheets, slides, or sections of an attached document (PDF, DOCX, XLSX, PPTX, CSV, HTML, or text) directly from the backend without waking or touching any runtime. Pass `ref` from the document header, optional `segment` (1-based) to paginate, or `find` to search inside the document.',
        inputSchema: toolInputJsonSchema(readDocSchema),
      },
    ],
    handlers: (ctx) => ({
      read_document: async (rawArgs) =>
        executeReadDocument(
          {
            teamId: ctx.teamId,
            sessionId: ctx.sessionId,
            userId: ctx.conversationOwnerUserId ?? ctx.userId,
          },
          rawArgs,
          deps,
        ),
    }),
  }
}
