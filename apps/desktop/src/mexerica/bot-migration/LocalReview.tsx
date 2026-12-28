// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { SetupReview } from '../../components/channels/BotImportSetupReview'
import { t } from '../../i18n'
import { ModalEmpty } from '../dialog/ModalLayout'

import { limits } from './selection'
import { migrationText, noteKind, reasonText } from './texts'

import type { Choice, Choices, selection } from './selection'
import type { MigrationPreview } from '../../../shared/mexerica/bot-migration'

export function Accounts({ connections }: { connections: string[] }) {
  return (
    <section className="space-y-1">
      <h3 className="font-medium">{connections.length ? t('Reconnect needed') : t('Accounts')}</h3>
      {connections.length > 0 && (
        <ul className="flex flex-wrap gap-x-5 gap-y-1">
          {connections.map((name, index) => (
            <li key={index} dir="auto">
              {name}
            </li>
          ))}
        </ul>
      )}
      <p className="text-secondary">{migrationText.reconnect()}</p>
    </section>
  )
}

function Notes({ notes }: Pick<MigrationPreview, 'notes'>) {
  if (!notes.length) return null
  const total = notes.reduce((count, note) => count + note.count, 0)

  return (
    <details className="rounded-lg bg-surface-sunken p-3">
      <summary className="cursor-pointer font-medium text-status-warning">
        {t('Warnings')} · {total}
      </summary>
      <ul className="mt-2 space-y-1 text-secondary">
        {notes.map(({ kind, name, count }, index) => (
          <li key={index} className="flex justify-between gap-2">
            <span>
              {noteKind(kind)} · <bdi>{reasonText(name)}</bdi>
              {name !== 'missing' && name !== 'limit' && name !== 'conflict' && (
                <span> · {migrationText.excluded()}</span>
              )}
            </span>
            <span className="tabular-nums">{count}</span>
          </li>
        ))}
      </ul>
    </details>
  )
}

export function LocalReview({
  preview,
  choices,
  checked,
  change,
}: {
  preview: MigrationPreview
  choices: Choices
  checked: ReturnType<typeof selection>
  change: (next: Choices) => void
}) {
  const { manifest, notes } = preview
  const { bots, connections, source } = manifest

  const section = (kind: keyof Choices, title: string) => {
    const count = checked.pick[kind].length
    const total = choices[kind].length
    const update = (index: number, next: Choice) =>
      change({ ...choices, [kind]: choices[kind].with(index, next) })

    if (!total) return null

    return (
      <section className="space-y-2">
        <h3 className="font-semibold">
          {t('{title} ({selected}/{total} selected)', { title, selected: count, total })}
        </h3>
        {total > limits[kind] && (
          <p className="text-status-warning">
            {t('Select up to {count} at a time.', { count: limits[kind] })}
          </p>
        )}
        {manifest[kind].map((setup, index) => (
          <SetupReview
            key={setup.key}
            setup={setup}
            bots={bots}
            edit={{
              choice: choices[kind][index],
              blocked: kind === 'chats' && checked.blocked[index],
              atLimit: count >= limits[kind],
              missing: kind === 'bots' ? checked.missing[index] : undefined,
              change: (next) => update(index, next),
            }}
          />
        ))}
      </section>
    )
  }

  return (
    <>
      <div className="space-y-1" role="status">
        <h3 className="font-semibold">
          {t('Local preview')} · {source.origin === 'openbot' ? 'OpenBot' : 'Grok Bot'}
        </h3>
        <p className="text-secondary">{migrationText.local()}</p>
        <p className="text-secondary">{migrationText.review()}</p>
        {(connections.length > 0 || bots.some((bot) => bot.modelHint)) && (
          <p className="text-xs text-tertiary">{migrationText.hints()}</p>
        )}
      </div>
      <Notes notes={notes} />
      {connections.length > 0 && <Accounts connections={connections} />}
      {!bots.length && <ModalEmpty title={migrationText.empty()} />}
      {section('bots', t('Bots'))}
      {section('chats', t('Groups'))}
    </>
  )
}
