// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useCallback, useRef, useState } from 'react'

import { t } from '../../i18n/index.ts'

import { useWorkspacePolling } from './useProjectWorkspaces.ts'
import { workspaceRequest } from './projectWorkspaceClient.ts'

import type { CommandContext, OutputChunk } from './contract.ts'

const limit = 1024 * 1024

export function CommandOutput({
  teamId,
  context,
  id,
  visible = true,
}: {
  teamId: string
  context: CommandContext
  id: string
  visible?: boolean
}) {
  const [chunks, setChunks] = useState<OutputChunk[]>([])
  const [error, setError] = useState(false)
  const cursor = useRef(0)
  const cleared = useRef(0)
  const { projectId, workspaceId } = context
  const read = useCallback(async () => {
    try {
      const output = await workspaceRequest('project-commands:output', teamId, {
        projectId,
        workspaceId,
        id,
        cursor: cursor.current,
      })

      setError(false)
      if (!output.length) return
      cursor.current = output.at(-1)!.cursor
      setChunks((previous) => {
        const all = [...previous, ...output].filter((chunk) => chunk.cursor > cleared.current)
        let size = 0
        let first = all.length

        while (first > 0 && size + all[first - 1].text.length <= limit)
          size += all[--first].text.length

        return all.slice(first)
      })
    } catch {
      setError(true)
    }
  }, [teamId, projectId, workspaceId, id])

  useWorkspacePolling(read, 350, visible, teamId)

  return (
    <section aria-label={t('Command output')} className="mt-2 grid gap-2 overflow-hidden">
      <div className="flex flex-wrap gap-2 text-xs">
        <button
          type="button"
          className="rounded px-2 py-1 hover:bg-state-hover"
          disabled={!chunks.length}
          onClick={() => {
            cleared.current = cursor.current
            setChunks([])
          }}
        >
          {t('Clear output')}
        </button>
        <button
          type="button"
          className="rounded px-2 py-1 hover:bg-state-hover"
          disabled={!chunks.length}
          onClick={() =>
            void navigator.clipboard
              .writeText(chunks.map((chunk) => chunk.text).join(''))
              .catch(() => setError(true))
          }
        >
          {t('Copy output')}
        </button>
      </div>
      {error && <span role="alert">{t('Could not read command output.')}</span>}
      <pre
        tabIndex={0}
        aria-label={t('Command output')}
        className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded bg-surface p-2 text-xs"
      >
        {chunks.map((chunk) => (
          <span
            className={chunk.stream === 'stderr' ? 'text-status-warning' : undefined}
            key={chunk.cursor}
          >
            {chunk.text}
          </span>
        ))}
      </pre>
    </section>
  )
}
