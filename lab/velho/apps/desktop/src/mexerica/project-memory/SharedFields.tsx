// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'

import { useMemoryProjects } from './projects'
import { roleLabel } from './shared'

import type { SharedDirectory, SharedGrant, SharedContent } from './contract'

type ContentProps = { value: SharedContent; change: (value: SharedContent) => void }
type GrantsProps = {
  people: SharedDirectory['people']
  grants: SharedGrant[]
  change: (entries: SharedGrant[]) => void
}

export function ProjectGrants({ people, grants, change }: GrantsProps) {
  const remaining = people.filter((person) => !grants.some((g) => g.id === person.id))
  const label = t('Add member')

  return (
    <div className="space-y-2 border-t border-line-control pt-3">
      <h3 className="font-medium">{t('Who has access')}</h3>
      {!grants.length && <p className="text-secondary">{t('Only me')}</p>}
      {grants.map((g) => {
        const name = people.find((p) => p.id === g.id)?.name ?? g.id

        return (
          <div key={g.id} className="flex items-center gap-2">
            <span className="min-w-0 flex-1 truncate">{name}</span>
            <AppSelect
              size="sm"
              ariaLabel={name}
              value={g.role}
              onValueChange={(role) => {
                if (role === 'editor' || role === 'reader')
                  change(grants.map((row) => (row.id === g.id ? { ...row, role } : row)))
              }}
              options={[
                { value: 'reader', label: roleLabel('reader') },
                { value: 'editor', label: roleLabel('editor') },
              ]}
            />
            <Button
              variant="ghost"
              size="xs"
              onClick={() => change(grants.filter((row) => row.id !== g.id))}
            >
              {t('Remove')}
            </Button>
          </div>
        )
      })}
      {remaining.length > 0 && grants.length < 40 && (
        <AppSelect
          ariaLabel={label}
          value=""
          size="sm"
          placeholder={label}
          onValueChange={(id) => {
            if (remaining.some((p) => p.id === id)) change([...grants, { id, role: 'reader' }])
          }}
          options={remaining.map((p) => ({ value: p.id, label: p.name }))}
        />
      )}
      <p className="text-xs text-secondary">
        {t(
          'Readers can consult this project. Editors can also change the text. Only the owner can manage access.',
        )}
      </p>
    </div>
  )
}

export function SharedFields({ value, change, readOnly }: { readOnly: boolean } & ContentProps) {
  const { name, note, decisions } = value

  return (
    <>
      <label className="block space-y-1">
        {t('Project name')}
        <input
          className={`${fieldClass} h-9 w-full px-3`}
          value={name}
          readOnly={readOnly}
          maxLength={80}
          onChange={(event) => change({ ...value, name: event.target.value })}
        />
      </label>
      <label className="block space-y-1">
        {t('Synced notes')}
        <textarea
          className={`${fieldClass} w-full resize-y p-3`}
          rows={4}
          maxLength={800}
          value={note}
          readOnly={readOnly}
          onChange={(event) => change({ ...value, note: event.target.value })}
        />
      </label>
      <div className="space-y-2">
        <h3 className="font-medium">
          {t('Project decisions')} ({decisions.length}/24)
        </h3>
        {decisions.map((text, index) => (
          <div key={index} className="flex items-start gap-2">
            <textarea
              className={`${fieldClass} min-w-0 flex-1 resize-y p-2`}
              rows={2}
              maxLength={500}
              aria-label={`${t('Project decisions')} ${String(index + 1)}`}
              value={text}
              readOnly={readOnly}
              onChange={(event) =>
                change({
                  ...value,
                  decisions: decisions.map((d, i) => (i === index ? event.target.value : d)),
                })
              }
            />
            {!readOnly && (
              <Button
                size="xs"
                variant="ghost"
                onClick={() =>
                  change({ ...value, decisions: decisions.filter((_, i) => i !== index) })
                }
              >
                {t('Remove')}
              </Button>
            )}
          </div>
        ))}
        {!readOnly && decisions.length < 24 && (
          <Button
            size="xs"
            variant="secondary"
            onClick={() => change({ ...value, decisions: [...decisions, ''] })}
          >
            {t('Add decision')}
          </Button>
        )}
      </div>
    </>
  )
}

// Every inclusion is a separate choice. Local references and chat metadata
// have no representation in the synchronized form.
export function LocalSelections({ teamId, value, change }: { teamId: string } & ContentProps) {
  const { projects } = useMemoryProjects(teamId)
  const [id, select] = useState('')
  const source = projects.find((item) => item.id === id)
  const label = t('Choose local text to copy')

  if (!projects.length) return null

  return (
    <details className="space-y-2 rounded-lg bg-surface-sunken p-3">
      <summary className="cursor-pointer font-medium">{label}</summary>
      <AppSelect
        size="sm"
        ariaLabel={label}
        value={id}
        onValueChange={select}
        placeholder={t('Choose a project')}
        options={projects.map((p) => ({ value: p.id, label: p.name, description: p.folders[0] }))}
      />
      {source && (
        <>
          <Button
            variant="secondary"
            size="xs"
            disabled={Boolean(value.name)}
            onClick={() => change({ ...value, name: source.name })}
          >
            {t('Copy project name')}
          </Button>
          {source.note && (
            <div className="space-y-1">
              <p className="whitespace-pre-wrap break-words">{source.note}</p>
              <Button
                variant="secondary"
                size="xs"
                disabled={Boolean(value.note)}
                onClick={() => change({ ...value, note: source.note })}
              >
                {t('Copy notes')}
              </Button>
            </div>
          )}
          {source.decisions?.map((d) => (
            <div
              key={`${d.sessionId}:${d.messageId}`}
              className="space-y-1 border-t border-line-control py-2"
            >
              <p className="whitespace-pre-wrap break-words">{d.text}</p>
              <Button
                variant="secondary"
                size="xs"
                disabled={value.decisions.includes(d.text) || value.decisions.length >= 24}
                onClick={() => change({ ...value, decisions: [...value.decisions, d.text] })}
              >
                {t('Copy decision')}
              </Button>
            </div>
          ))}
        </>
      )}
    </details>
  )
}
