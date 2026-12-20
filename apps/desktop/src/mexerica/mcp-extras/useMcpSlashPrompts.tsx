import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { focusAtEndSoon } from '../../components/agent/panel/composerSerialize'
import { queryKeys } from '../../lib/query/keys'

import { McpPromptDialog } from './McpPromptDialog'

import type { McpPromptDescriptor } from '../../../shared/mexerica/mcp-extras'
import type { McpPromptsResponse } from '../../../shared/mexerica/mcp-extras'
import type { RefObject } from 'react'

export function useMcpSlashPrompts(opts: {
  teamId?: string
  sessionId?: string
  mcpServerIds?: readonly string[]
  readOnly?: boolean
  editorRef: RefObject<HTMLDivElement | null>
  onEdited: () => void
}) {
  const { teamId, sessionId, mcpServerIds, readOnly, editorRef, onEdited } = opts
  const [selected, setSelected] = useState<McpPromptDescriptor | null>(null)
  const serverIdsKey = mcpServerIds ? [...mcpServerIds].sort((a, b) => a.localeCompare(b)) : []
  const enabled = Boolean(
    !readOnly && teamId && sessionId && mcpServerIds && mcpServerIds.length > 0,
  )

  const { data } = useQuery<McpPromptsResponse | null>({
    queryKey: queryKeys.mcpPrompts(teamId ?? '', sessionId ?? '', serverIdsKey),
    queryFn: () => window.api.mexericaListMcpPrompts(sessionId!, teamId!),
    enabled,
    staleTime: 30_000,
    retry: false,
  })

  const prompts: McpPromptDescriptor[] = enabled ? (data?.prompts ?? []) : []

  function insertText(text: string) {
    const editor = editorRef.current

    if (!editor || !text.trim()) return
    const existing = editor.textContent ?? ''

    editor.append(document.createTextNode((existing.trim() ? '\n\n' : '') + text.trim()))
    onEdited()
    setSelected(null)
    focusAtEndSoon(editorRef)
  }

  const dialog =
    selected && teamId && sessionId ? (
      <McpPromptDialog
        key={`${selected.serverId}:${selected.name}`}
        prompt={selected}
        teamId={teamId}
        sessionId={sessionId}
        onClose={() => setSelected(null)}
        onInsert={insertText}
      />
    ) : null

  return {
    prompts,
    openPrompt: (prompt: McpPromptDescriptor) => setSelected(prompt),
    dialog,
  }
}
