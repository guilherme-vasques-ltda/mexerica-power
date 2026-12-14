// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { X as XIcon } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { api } from '../../api'
import { parseAtlasError } from '../../api/errors'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { refreshMcpServers } from '../../lib/query/mcp-servers'
import { invalidMcpField } from '../../mexerica/mcp-editor-validation'
import { Field } from '../settings/shared'
import { inputClasses } from '../settings/styles'

import { draftOf, inputOf, updateDraftUrl } from './mcpServerEditorDraft'

import type { Draft, HeaderRow, McpServerEditorTarget } from './mcpServerEditorDraft'
import type { TeamMcpServer } from '../../types/mcp-servers'

export type { McpServerEditorTarget }

function HeaderFields({
  headers,
  onChange,
}: {
  headers: HeaderRow[]
  onChange: (headers: HeaderRow[]) => void
}) {
  const setHeader = (index: number, patch: Partial<HeaderRow>) =>
    onChange(headers.map((h, i) => (i === index ? { ...h, ...patch } : h)))

  return (
    <fieldset>
      <legend className="mb-1.5 text-[12.5px] font-medium text-secondary">{t('Headers')}</legend>
      <p className="mb-2 text-[12px] text-tertiary">
        {t(
          'Sent with every request, e.g. Authorization: Bearer <key>. Values are stored encrypted and never shown again.',
        )}
      </p>
      <div className="space-y-2">
        {headers.map((header, index) => (
          <div key={index} className="flex items-center gap-2">
            <div className="w-2/5 shrink-0">
              <input
                value={header.name}
                onChange={(e) => setHeader(index, { name: e.target.value, saved: false })}
                placeholder="Authorization"
                aria-label={t('Header name')}
                className={inputClasses}
              />
            </div>
            <div className="min-w-0 flex-1">
              <input
                type="password"
                value={header.value}
                onChange={(e) => setHeader(index, { value: e.target.value })}
                placeholder={header.saved ? t('Saved. Leave blank to keep it.') : 'Bearer …'}
                aria-label={t('Header value')}
                className={inputClasses}
              />
            </div>
            <IconButton
              label={t('Remove header')}
              icon={<XIcon />}
              onClick={() => onChange(headers.filter((_, i) => i !== index))}
            />
          </div>
        ))}
      </div>
      {headers.length < 10 && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="mt-2"
          onClick={() => onChange([...headers, { name: '', value: '', saved: false }])}
        >
          + {t('Add header')}
        </Button>
      )}
    </fieldset>
  )
}

export function McpServerEditorDialog({
  teamId,
  target,
  onClose,
  onSaved,
  onCreated,
}: {
  teamId: string
  target: McpServerEditorTarget
  onClose: () => void
  onSaved?: () => void
  onCreated?: (server: TeamMcpServer) => void
}) {
  const [draft, setDraft] = useState<Draft>(() => draftOf(target))
  const [saving, setSaving] = useState(false)
  const [openedFor, setOpenedFor] = useState<McpServerEditorTarget>(target)
  const [openedTeam, setOpenedTeam] = useState(teamId)
  const [session, setSession] = useState({})
  const latestSession = useRef(session)
  const closedTeam = useRef(teamId)

  useEffect(() => {
    latestSession.current = session
  }, [session])

  useEffect(() => {
    if (closedTeam.current === teamId) return
    closedTeam.current = teamId
    onClose()
  }, [teamId, onClose])

  if (target !== openedFor || teamId !== openedTeam) {
    setOpenedFor(target)
    setOpenedTeam(teamId)
    setDraft(draftOf(teamId === openedTeam ? target : null))
    setSaving(false)
    setSession({})
  }

  const originalUrl = target && target !== 'new' ? target.url : undefined

  async function save() {
    const invalid = invalidMcpField(draft)

    if (invalid) {
      const messages = {
        name: t(
          'Name: start with A-Z, a-z or 0-9. Use only these characters, - or _ (up to 64). Example: my-mcp.',
        ),
        reserved: t('This name is reserved. Choose another name.'),
        url: t(
          'Use the HTTPS MCP endpoint, not the login page. Remove credentials, query parameters and fragments.',
        ),
        headers: t(
          'Check the headers. Use unique, allowed names and fill in new values or remove incomplete rows.',
        ),
      }

      toast.error(t('Couldn’t save the MCP server'), messages[invalid])

      return
    }
    const input = inputOf(draft, originalUrl)

    setSaving(true)
    const opened = session

    try {
      if (target === 'new') {
        const server = await api.atlasCreateMcpServer(teamId, input)

        if (latestSession.current === opened) onCreated?.(server)
      } else if (target) await api.atlasUpdateMcpServer(teamId, target.id, input)
      toast.success(t('MCP server saved'))
      refreshMcpServers(teamId)
      onSaved?.()
      if (latestSession.current === opened) onClose()
    } catch (err) {
      toast.apiError(
        parseAtlasError(err).code === 'validation_error'
          ? t('Check that the MCP URL uses HTTPS and is allowed by your server.')
          : t('Couldn’t save the MCP server'),
        err,
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open={target !== null}
      onClose={onClose}
      title={target === 'new' ? t('New MCP server') : t('Edit MCP server')}
      description={t(
        'Enter the HTTPS MCP endpoint, not the login page. Saving does not sign you in with OAuth.',
      )}
      width={600}
      footer={
        <div className="flex items-center justify-end gap-2 px-5 py-3">
          <Button type="button" variant="secondary" size="sm" onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            disabled={saving}
            onClick={() => void save()}
          >
            {saving ? t('Saving…') : t('Save')}
          </Button>
        </div>
      }
    >
      <div className="space-y-4 px-5 py-4">
        <Field label={t('Name')}>
          <input
            value={draft.name}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            maxLength={64}
            placeholder="my-mcp"
            className={inputClasses}
            autoFocus
          />
        </Field>
        <Field label={t('URL')}>
          <input
            value={draft.url}
            onChange={(e) => setDraft(updateDraftUrl(draft, e.target.value, originalUrl))}
            maxLength={2048}
            placeholder="https://example.com/mcp"
            className={inputClasses}
          />
        </Field>
        <HeaderFields
          headers={draft.headers}
          onChange={(headers) => setDraft({ ...draft, headers })}
        />
      </div>
    </Modal>
  )
}
