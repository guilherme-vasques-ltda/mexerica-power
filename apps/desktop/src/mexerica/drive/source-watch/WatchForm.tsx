import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { Button } from '../../../components/ui/button'
import { Checkbox } from '../../../components/ui/checkbox'
import { InputGroup, InputGroupInput } from '../../../components/ui/input-group'
import { AppSelect } from '../../../components/ui/select'
import { t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'
import { RESEARCH_SERVICE_INFO } from '../../research/contract'
import { useResearchState } from '../../research/use-research'

import { watchDocuments } from './client'

import type { DriveChoice } from '../contract'
import type { WatchInput } from './contract'

export function WatchForm({
  teamId,
  userId,
  currentId,
  agents,
  busy,
  submit,
}: {
  teamId: string
  userId: string
  currentId: string
  agents: DriveChoice[]
  busy: boolean
  submit: (value: WatchInput) => void
}) {
  const docs = useQuery(watchDocuments(teamId, userId), queryClient)
  const settings = useResearchState(userId, true)
  const active = settings.data?.active
  const [botId, setBotId] = useState('')
  const [url, setUrl] = useState('')
  const [statement, setStatement] = useState('')
  const [selected, setSelected] = useState([currentId])
  const eligible = agents.filter(
    (agent) => active && settings.data?.bots[active].includes(agent.id),
  )
  const agentId = eligible.some((agent) => agent.id === botId) ? botId : eligible[0]?.id
  const documentIds = selected.filter((id) => docs.data?.some((doc) => doc.id === id))

  if (docs.isPending || settings.isPending) return <p role="status">{t('Loading…')}</p>
  if (docs.isError || settings.isError)
    return (
      <Button
        variant="secondary"
        onClick={() => {
          void docs.refetch()
          void settings.refetch()
        }}
      >
        {t('Try again')}
      </Button>
    )
  if (!active || !agentId || !eligible.length)
    return <p>{t('Allow an Agent to use web research in Settings.')}</p>

  return (
    <form
      className="space-y-4 text-sm"
      onSubmit={(event) => {
        event.preventDefault()
        if (!busy && documentIds.length && url.trim() && statement.trim())
          submit({
            botId: agentId,
            documentIds,
            url: url.trim(),
            statement: statement.trim(),
            service: active,
          })
      }}
    >
      <AppSelect
        ariaLabel={t('Agent')}
        value={agentId}
        onValueChange={setBotId}
        options={eligible.map(({ id, name }) => ({ value: id, label: name }))}
        disabled={busy}
      />
      <label className="block space-y-1">
        <span>{t('Public source URL')}</span>
        <InputGroup>
          <InputGroupInput
            type="url"
            required
            value={url}
            maxLength={2048}
            disabled={busy}
            onChange={(event) => setUrl(event.target.value)}
          />
        </InputGroup>
      </label>
      <label className="block space-y-1">
        <span>{t('Statement from the source')}</span>
        <InputGroup>
          <InputGroupInput
            required
            value={statement}
            maxLength={1000}
            disabled={busy}
            onChange={(event) => setStatement(event.target.value)}
          />
        </InputGroup>
      </label>
      <p className="text-secondary">{t('Enter one statement with a value and its context.')}</p>
      <fieldset className="space-y-1">
        <legend>{t('Choose documents')}</legend>
        <div className="max-h-40 space-y-1 overflow-y-auto">
          {docs.data?.map((doc) => (
            <label key={doc.id} className="flex items-start gap-2 py-1">
              <Checkbox
                aria-label={t('Select {name}', { name: doc.title })}
                checked={documentIds.includes(doc.id)}
                disabled={busy || (documentIds.length >= 8 && !documentIds.includes(doc.id))}
                onCheckedChange={(checked) =>
                  setSelected((before) =>
                    checked ? [...before, doc.id] : before.filter((id) => id !== doc.id),
                  )
                }
              />
              <span className="min-w-0 break-words">{doc.title}</span>
            </label>
          ))}
        </div>
        {!docs.data?.length && <p>{t('No private documents available')}</p>}
      </fieldset>
      <p className="text-secondary">
        {t('{service} receives the URL only. Your account may be charged.', {
          service: RESEARCH_SERVICE_INFO[active].name,
        })}
      </p>
      <Button
        type="submit"
        disabled={busy || !documentIds.length || !statement.trim() || !url.trim()}
      >
        {busy ? t('Reading source…') : t('Follow source')}
      </Button>
    </form>
  )
}
