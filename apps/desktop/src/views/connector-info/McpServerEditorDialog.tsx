// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useEffect, useRef, useState } from 'react'

import { api } from '../../api'
import { parseAtlasError } from '../../api/errors'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { refreshMcpServers } from '../../lib/query/mcp-servers'
import { invalidMcpField } from '../../mexerica/mcp-editor-validation'
import { McpIconField } from '../../mexerica/McpIconField'
import { SavedMcpCheck } from '../../mexerica/SavedMcpCheck'
import { saveMcpIconChange } from '../../mexerica/use-mcp-icons'
import { HeaderFields } from '../settings/HeaderFields'
import { Field } from '../settings/shared'
import { inputClasses } from '../settings/styles'

import { McpProbeFeedbackPanel } from './McpProbeFeedbackPanel'
import { draftOf, inputOf, updateDraftUrl } from './mcpServerEditorDraft'
import { runMcpServerProbe } from './mcpServerProbe'

import type { McpIconChange } from '../../../shared/mexerica/mcp-icons'
import type { TeamMcpServer } from '../../types/mcp-servers'
import type { Draft, McpServerEditorTarget } from './mcpServerEditorDraft'
import type { ProbeFeedback } from './mcpServerProbe'

function invalidFieldMessage(field: 'name' | 'reserved' | 'url' | 'headers'): string {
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

  return messages[field]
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
  const [saved, setSaved] = useState<TeamMcpServer>()
  const [checkingSaved, setCheckingSaved] = useState(false)
  const [saving, setSaving] = useState(false)
  const [probing, setProbing] = useState(false)
  const [probeFeedback, setProbeFeedback] = useState<ProbeFeedback | null>(null)
  const [icon, setIcon] = useState<McpIconChange>()
  const [openedFor, setOpenedFor] = useState<McpServerEditorTarget>(target)
  const [openedTeam, setOpenedTeam] = useState(teamId)
  const [session, setSession] = useState({})
  const latestSession = useRef(session)
  const probeSeq = useRef(0)
  const closedTeam = useRef(teamId)

  useEffect(() => {
    latestSession.current = session

    return () => {
      latestSession.current = {}
    }
  }, [session])

  useEffect(() => {
    if (closedTeam.current === teamId) return
    closedTeam.current = teamId
    onClose()
  }, [teamId, onClose])

  if (target !== openedFor || teamId !== openedTeam) {
    setSaved(undefined)
    setCheckingSaved(false)
    setOpenedFor(target)
    setOpenedTeam(teamId)
    setDraft(draftOf(teamId === openedTeam ? target : null))
    setSaving(false)
    setProbing(false)
    setProbeFeedback(null)
    setIcon(undefined)
    setSession({})
  }

  const editing = saved ?? target
  const originalUrl = editing && editing !== 'new' ? editing.url : undefined

  function invalidateProbe() {
    probeSeq.current += 1
    setProbing(false)
    setProbeFeedback(null)
  }

  async function probe(server?: TeamMcpServer) {
    const opened = session
    const seq = ++probeSeq.current

    setProbing(true)
    setProbeFeedback(null)
    const feedback = await runMcpServerProbe(
      teamId,
      server ?? editing,
      server ? draftOf(server) : draft,
    )

    if (latestSession.current === opened && probeSeq.current === seq) {
      setProbeFeedback(feedback)
      setProbing(false)
    }
  }

  async function save() {
    if (!editing || saving) return
    const invalid = invalidMcpField(draft)

    if (invalid) {
      toast.error(t('Couldn’t save the MCP server'), invalidFieldMessage(invalid))

      return
    }
    const input = inputOf(draft, originalUrl)

    setSaving(true)
    const opened = session

    try {
      const server =
        editing === 'new'
          ? await api.atlasCreateMcpServer(teamId, input)
          : await api.atlasUpdateMcpServer(teamId, editing.id, input)

      refreshMcpServers(teamId)
      if (latestSession.current !== opened) return
      setSaved(server)
      setDraft(draftOf(server))
      setIcon(undefined)
      setCheckingSaved(true)
      void saveMcpIconChange(teamId, server.id, icon)
      void probe(server)
      onSaved?.()
    } catch (err) {
      if (latestSession.current !== opened) return
      toast.apiError(
        parseAtlasError(err).code === 'validation_error'
          ? t('Check that the MCP URL uses HTTPS and is allowed by your server.')
          : t('Couldn’t save the MCP server'),
        err,
        { fallback: t('Check your connection and try again.') },
      )
    } finally {
      if (latestSession.current === opened) setSaving(false)
    }
  }

  if (checkingSaved && saved)
    return (
      <SavedMcpCheck
        name={saved.name}
        feedback={probeFeedback}
        onClose={onClose}
        onRetry={() => void probe(saved)}
        onEdit={() => {
          invalidateProbe()
          setCheckingSaved(false)
        }}
        onDone={() => {
          if (target === 'new') onCreated?.(saved)
          onClose()
        }}
      />
    )

  return (
    <Modal
      open={target !== null}
      onClose={onClose}
      title={editing === 'new' ? t('New MCP server') : t('Edit MCP server')}
      description={t(
        'Enter the HTTPS MCP endpoint, not the login page. Saving does not sign you in with OAuth.',
      )}
      width={600}
      footer={
        <div className="flex items-center justify-between gap-2 px-5 py-3">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={probing || saving}
            onClick={() => void probe()}
          >
            {probing ? t('Testing…') : t('Test connection')}
          </Button>
          <div className="flex items-center gap-2">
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
            onChange={(e) => {
              setDraft(updateDraftUrl(draft, e.target.value, originalUrl))
              invalidateProbe()
            }}
            maxLength={2048}
            placeholder="https://example.com/mcp"
            className={inputClasses}
          />
        </Field>
        <McpIconField
          teamId={teamId}
          serverId={editing && editing !== 'new' ? editing.id : undefined}
          change={icon}
          onChange={setIcon}
        />
        <HeaderFields
          hint={t(
            'Sent with every request, e.g. Authorization: Bearer <key>. Values are stored encrypted and never shown again.',
          )}
          headers={draft.headers}
          onChange={(headers) => {
            setDraft({ ...draft, headers })
            invalidateProbe()
          }}
        />
        {probeFeedback && <McpProbeFeedbackPanel feedback={probeFeedback} />}
      </div>
    </Modal>
  )
}
