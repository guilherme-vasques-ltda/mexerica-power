// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { t } from '../../i18n'
import { CopyButton } from '../../mexerica/bot-bridge/steps'
import { ItemList } from '../../mexerica/bot-migration/ItemList'
import { limits } from '../../mexerica/bot-migration/selection'
import { migrationText, reasonText } from '../../mexerica/bot-migration/texts'
import { composioEventSummary } from '../../views/triggers/composioEvent'
import { Checkbox } from '../ui/checkbox'

import type { BotImportPreview, BotImportSetup } from '../../api/bot-import-types'
import type { Choice } from '../../mexerica/bot-migration/selection'
import type { ReactNode } from 'react'

type Manifest = BotImportPreview['manifest']
type Setup = (Manifest['bots'][number] & { modelHint?: string }) | Manifest['chats'][number]

function scheduleLabel({ name, schedule, timeZone, prompt }: BotImportSetup['schedules'][number]) {
  let when = t('Requires manual setup')

  if (schedule.kind === 'cron') when = `${schedule.expression} · ${timeZone}`
  if (schedule.kind === 'event') when = composioEventSummary(schedule)

  return (
    <>
      {name} · <bdi>{when}</bdi> · {t('Paused')}
      <span className="block text-xs text-secondary" dir="auto">
        {prompt}
      </span>
    </>
  )
}

function ManualTasks({ tasks }: { tasks: BotImportSetup['manualTasks'] }) {
  if (!tasks.length) return null

  return (
    <div className="space-y-1 pt-2">
      <h4 className="font-medium text-status-warning">
        {t('Manual setup')} · {tasks.length}
      </h4>
      <p className="text-xs text-secondary">{migrationText.manual()}</p>
      {tasks.map(({ name, reason, prompt }, index) => {
        const [code, ...detail] = reason.split(' ')

        return (
          <details key={index} className="py-1">
            <summary className="cursor-pointer">
              <bdi>{name}</bdi> ·{' '}
              <bdi className="text-secondary">
                {reasonText(code)} {detail.join(' ')}
              </bdi>
            </summary>
            {prompt && (
              <div className="space-y-2 py-2 ps-4">
                <p className="whitespace-pre-wrap" dir="auto">
                  {prompt}
                </p>
                <CopyButton value={prompt} label={t('Copy instruction')} />
              </div>
            )}
          </details>
        )
      })}
    </div>
  )
}

type Props = {
  setup: Setup
  bots: Manifest['bots']
  children?: ReactNode
  hideFiles?: boolean
  edit?: {
    choice: Choice
    blocked: boolean
    atLimit: boolean
    missing?: string[]
    change: (next: Choice) => void
  }
}

/** The same content is selectable on this computer and read-only in the server preview. */
export function SetupReview({ setup, bots, children, edit, hideFiles }: Props) {
  const choice = edit?.choice
  const disabled = Boolean(edit && (!choice?.included || edit.blocked))
  const nameOf = (key: string) => bots.find((bot) => bot.key === key)?.name ?? t('Missing')
  const change = (fields: Partial<Choice>) => {
    if (edit) edit.change({ ...edit.choice, ...fields })
  }

  return (
    <section aria-label={setup.name} className="rounded-xl bg-surface-panel p-3">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <label className="flex min-w-0 items-center gap-2 text-sm font-semibold">
          {edit && (
            <Checkbox
              checked={edit.choice.included}
              disabled={!edit.choice.included && (edit.blocked || edit.atLimit)}
              onCheckedChange={(included) => change({ included })}
            />
          )}
          <bdi>{setup.name}</bdi>
        </label>
        {children}
      </div>
      {edit && 'avatar' in setup && setup.avatar && (
        <p className="text-xs text-secondary">
          {t('Photo')} · <bdi>{setup.avatar}</bdi>
        </p>
      )}
      {'modelHint' in setup && setup.modelHint && (
        <p className="text-xs text-secondary">
          {t('Model')} · <bdi>{setup.modelHint}</bdi>
        </p>
      )}
      {'members' in setup && (
        <p className="text-xs text-secondary">
          {t('Members')} · <bdi>{setup.members.map(nameOf).join(', ')}</bdi>
          {setup.lead && (
            <>
              {' '}
              · {t('Lead')} · <bdi>{nameOf(setup.lead)}</bdi>
            </>
          )}
        </p>
      )}
      {edit?.blocked && <p className="text-status-warning">{migrationText.missingMember()}</p>}
      {edit?.missing?.map((file) => (
        <p key={file} className="text-status-warning">
          {t('Missing')} · <bdi>{file}</bdi>
        </p>
      ))}
      {setup.instructions && (
        <details>
          <summary className="cursor-pointer py-1 text-secondary">{t('Instructions')}</summary>
          <p className="whitespace-pre-wrap py-1 ps-4" dir="auto">
            {setup.instructions}
          </p>
        </details>
      )}
      {'files' in setup && (
        <>
          <ItemList
            title={t('Memories')}
            items={setup.memories}
            limit={limits.memories}
            value={(_, index) => index}
            label={(memory) => memory}
            selected={choice?.memories}
            change={(memories) => change({ memories })}
            disabled={disabled}
          />
          <ItemList
            title={t('Skills')}
            items={setup.skills}
            limit={limits.skills}
            value={(skill) => skill.key}
            label={(skill) => skill.directory}
            selected={choice?.skills}
            change={(skills) => change({ skills })}
            disabled={disabled}
          />
          {!hideFiles && (
            <ItemList
              title={t('Files')}
              items={setup.files}
              limit={limits.files}
              value={(file) => file.path}
              label={(file) => (
                <>
                  {file.destination}
                  {file.destination !== file.path && (
                    <span className="block text-xs text-tertiary" dir="auto">
                      {file.path}
                    </span>
                  )}
                </>
              )}
              selected={choice?.files}
              change={(files) => change({ files })}
              disabled={disabled}
            />
          )}
        </>
      )}
      <ItemList
        title={t('Routines')}
        items={setup.schedules}
        limit={limits.schedules}
        value={(routine) => routine.key}
        label={scheduleLabel}
        selected={choice?.schedules}
        change={(schedules) => change({ schedules })}
        disabled={disabled}
      />
      <ManualTasks tasks={setup.manualTasks} />
    </section>
  )
}
