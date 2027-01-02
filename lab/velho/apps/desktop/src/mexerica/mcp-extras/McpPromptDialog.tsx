import { useCallback, useEffect, useState } from 'react'

import { MAX_PROMPT_ARG_CHARS, validatePromptArgs } from '../../../shared/mexerica/mcp-extras'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { ModalFooter } from '../dialog/ModalLayout'

import { mcpExtrasCopy } from './copy'

import type { ExpandedMcpPrompt, McpPromptDescriptor } from '../../../shared/mexerica/mcp-extras'

export function McpPromptDialog({
  prompt,
  sessionId,
  teamId,
  onClose,
  onInsert,
}: {
  prompt: McpPromptDescriptor
  sessionId: string
  teamId: string
  onClose: () => void
  onInsert: (text: string) => void
}) {
  const copy = mcpExtrasCopy()
  const hasRequired = prompt.arguments.some((a) => a.required)
  const [argValues, setArgValues] = useState<Record<string, string>>({})
  const [preview, setPreview] = useState<ExpandedMcpPrompt | null>(null)
  const [loading, setLoading] = useState(!hasRequired)
  const [error, setError] = useState<string | null>(null)

  const loadPreview = useCallback(
    async (values: Record<string, string>) => {
      const check = validatePromptArgs(prompt, values)

      if (!check.ok) {
        setError(check.tooLong.length > 0 ? copy.argTooLong : copy.missingRequiredArgs)

        return
      }
      setError(null)
      setLoading(true)
      try {
        const result = await window.api.mexericaGetMcpPrompt(
          sessionId,
          teamId,
          prompt.serverId,
          prompt.name,
          check.args,
        )

        setPreview(result)
      } catch (err) {
        setError(err instanceof Error ? err.message : copy.previewEmpty)
      } finally {
        setLoading(false)
      }
    },
    [copy.argTooLong, copy.missingRequiredArgs, copy.previewEmpty, prompt, sessionId, teamId],
  )

  useEffect(() => {
    if (hasRequired) return
    let active = true

    void window.api
      .mexericaGetMcpPrompt(sessionId, teamId, prompt.serverId, prompt.name, {})
      .then((result) => {
        if (active) setPreview(result)
      })
      .catch((err: unknown) => {
        if (active) setError(err instanceof Error ? err.message : copy.previewEmpty)
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [copy.previewEmpty, hasRequired, prompt.name, prompt.serverId, sessionId, teamId])

  return (
    <Modal
      open
      onClose={onClose}
      title={`${prompt.serverName}: ${prompt.title ?? prompt.name}`}
      width={540}
      footer={
        <ModalFooter>
          <Button size="sm" type="button" variant="ghost" onClick={onClose}>
            {copy.cancelButton}
          </Button>
          <Button
            size="sm"
            type="button"
            variant="secondary"
            disabled={loading}
            onClick={() => void loadPreview(argValues)}
          >
            {copy.previewButton}
          </Button>
          <Button
            size="sm"
            type="button"
            disabled={loading || !preview?.text.trim()}
            onClick={() => {
              if (preview?.text) onInsert(preview.text)
            }}
          >
            {copy.insertButton}
          </Button>
        </ModalFooter>
      }
    >
      <div className="space-y-3 px-5 pb-4 text-sm">
        <p className="text-xs text-tertiary">{copy.promptNotice}</p>
        {prompt.description && <p className="text-xs text-secondary">{prompt.description}</p>}

        {prompt.arguments.length > 0 && (
          <div className="space-y-2.5">
            {prompt.arguments.map((arg) => (
              <div key={arg.name} className="space-y-1">
                <label className="block text-xs font-medium text-main">
                  {arg.title ?? arg.name}
                  {arg.required ? ' *' : ''}
                </label>
                {arg.description && <p className="text-[11px] text-tertiary">{arg.description}</p>}
                <input
                  className={`${fieldClass} h-8`}
                  maxLength={MAX_PROMPT_ARG_CHARS}
                  disabled={loading}
                  value={argValues[arg.name] ?? ''}
                  onChange={(e) => {
                    const next = { ...argValues, [arg.name]: e.target.value }

                    setArgValues(next)
                    setPreview(null)
                    setError(null)
                  }}
                />
              </div>
            ))}
          </div>
        )}

        {loading && <p className="text-xs text-secondary">{copy.loadingPreview}</p>}
        {error && (
          <p role="alert" className="text-xs text-error">
            {error}
          </p>
        )}
        {preview && (
          <div className="space-y-1.5">
            {(preview.omitted > 0 || preview.truncated) && (
              <p className="text-[11px] text-warning">
                {preview.omitted > 0 ? `${copy.omittedBlocks} ${String(preview.omitted)}. ` : ''}
                {preview.truncated ? copy.truncatedOutput : ''}
              </p>
            )}
            <pre className="max-h-56 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-subtle bg-surface-sunken p-2.5 text-xs text-main">
              {preview.text}
            </pre>
          </div>
        )}
        {!loading && !preview && !error && (
          <p className="text-xs text-tertiary">{copy.previewEmpty}</p>
        )}
      </div>
    </Modal>
  )
}
