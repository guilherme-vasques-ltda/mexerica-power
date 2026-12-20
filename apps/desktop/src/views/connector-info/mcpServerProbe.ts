// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { api } from '../../api'
import { parseAtlasError } from '../../api/errors'
import { t } from '../../i18n'
import { invalidMcpProbeField } from '../../mexerica/mcp-editor-validation'

import { probeInputOf } from './mcpServerEditorDraft'

import type { McpServerProbeResult } from '../../types/mcp-servers'
import type { Draft, McpServerEditorTarget } from './mcpServerEditorDraft'

export type ProbeFeedback =
  { kind: 'result'; result: McpServerProbeResult } | { kind: 'error'; message: string }

export async function runMcpServerProbe(
  teamId: string,
  target: McpServerEditorTarget,
  draft: Draft,
): Promise<ProbeFeedback> {
  const invalid = invalidMcpProbeField(draft)

  if (invalid) {
    const messages = {
      url: t(
        'Use the HTTPS MCP endpoint, not the login page. Remove credentials, query parameters and fragments.',
      ),
      headers: t(
        'Check the headers. Use unique, allowed names and fill in new values or remove incomplete rows.',
      ),
    }

    return { kind: 'error', message: messages[invalid] }
  }

  try {
    const result = await api.atlasProbeMcpServer(teamId, probeInputOf(draft, target))

    return { kind: 'result', result }
  } catch (err) {
    const parsed = parseAtlasError(err)

    return {
      kind: 'error',
      message:
        parsed.code === 'validation_error'
          ? t('Check that the MCP URL uses HTTPS and is allowed by your server.')
          : parsed.message || t('Couldn’t test the MCP server'),
    }
  }
}
