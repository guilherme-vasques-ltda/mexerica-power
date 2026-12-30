import { X } from 'lucide-react'
import { useState } from 'react'

import { SummarySection } from '../../components/agent/summary/SummarySection'
import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { fieldClass } from '../../components/ui/input-group'
import { t } from '../../i18n'
import { openBotEditor } from '../bot-settings/openBotEditor'
import { ReadFailed } from '../whatsapp/ReadFailed'

import { isNewer, mergeNotes } from './contract'
import { Requirements } from './Requirements'
import { RoutineChecks } from './RoutineChecks'
import { packageText } from './texts'
import {
  packageRoutineReview,
  useBotPackage,
  useBotPackages,
  useSaveNotes,
  useUpdateBotPackage,
} from './use-bot-packages'

import type { BotPackage, NoteRow } from './contract'

const MAX_NOTES = 60
const MAX_CHARS = 500

/** The package a Bot came from, for its owner: update, connections, commands and starting notes. */
export function BotPackageSection({
  teamId,
  bot,
  owned,
  onOpenAutomations,
}: {
  teamId: string
  bot: string
  owned: boolean
  /** Inside the Agent's editor: shows its automations there, so a note being written stays. */
  onOpenAutomations?: () => void
}) {
  const read = useBotPackage(teamId, bot, owned)
  const offered = useBotPackages()
  const update = useUpdateBotPackage(teamId)
  const showRoutines = packageRoutineReview.use()
  const own = read.data

  if (!owned) return null
  if (read.isError && !own)
    return (
      <SummarySection title={packageText.section()}>
        <ReadFailed text={packageText.readFailed()} onRetry={() => void read.refetch()} />
      </SummarySection>
    )
  if (!own) return null
  // The migration uses the Bot's private skill store, without a catalog version or starting notes.
  if (own.packageId.startsWith('migration:'))
    return (
      <SummarySection title={t('Skills')}>
        <ul className="space-y-2 text-[13px] [overflow-wrap:anywhere]">
          {own.skills.map(({ key, description }) => (
            <li key={key}>
              <bdi className="font-medium">{key}</bdi>
              <p dir="auto" className="text-secondary">
                {description}
              </p>
            </li>
          ))}
        </ul>
      </SummarySection>
    )
  const card = offered.find((entry) => entry.id === own.packageId)
  const newer = card && isNewer(card.version, own.version)

  return (
    <SummarySection title={packageText.section()}>
      <div className="space-y-4 text-[13px]">
        <div className="flex items-center justify-between gap-3">
          <span className="text-secondary">
            {card?.name ?? own.packageId} · <span dir="ltr">{own.version}</span>
          </span>
          {newer && (
            <Button
              size="sm"
              variant="secondary"
              disabled={update.isPending}
              onClick={() => update.mutate({ bot, packageId: own.packageId })}
            >
              {update.isPending ? packageText.updating() : packageText.update()}
            </Button>
          )}
        </div>
        {newer && <p className="text-xs text-tertiary">{packageText.updateHint()}</p>}
        {own.requirements.length > 0 && (
          <section className="space-y-2" aria-label={packageText.connections()}>
            <h4 className="text-xs font-medium text-secondary">{packageText.connections()}</h4>
            <Requirements teamId={teamId} rows={own.requirements} />
          </section>
        )}
        {showRoutines && own.routineChecks.length > 0 && (
          <section className="space-y-2" aria-label={packageText.routines()}>
            <h4 className="text-xs font-medium text-secondary">{packageText.routines()}</h4>
            <RoutineChecks
              key={bot}
              teamId={teamId}
              routines={own.routineChecks}
              names={card?.routines ?? []}
              refresh={() => void read.refetch()}
              onOpenAutomations={(origin) =>
                onOpenAutomations ? onOpenAutomations() : openBotEditor(bot, 'automations', origin)
              }
            />
          </section>
        )}
        {own.commands.length > 0 && (
          <section className="space-y-1" aria-label={packageText.commands()}>
            <h4 className="text-xs font-medium text-secondary">{packageText.commands()}</h4>
            <ul className="space-y-1 text-xs text-secondary">
              {own.commands.map((command) => (
                <li key={command.key}>
                  <span className="font-medium text-primary" dir="ltr">
                    /{command.key}
                  </span>
                  : {command.description}
                </li>
              ))}
            </ul>
          </section>
        )}
        <Notes key={bot} teamId={teamId} bot={bot} own={own} />
      </div>
    </SummarySection>
  )
}

function Notes({ teamId, bot, own }: { teamId: string; bot: string; own: BotPackage }) {
  const save = useSaveNotes(teamId, bot)
  // Kept until it is saved, whatever an update or a change made elsewhere brings meanwhile.
  const [draft, setDraft] = useState<{ base: BotPackage['memories']; rows: NoteRow[] }>()
  const notes = draft
    ? mergeNotes(draft.base, draft.rows, own.memories)
    : own.memories.map((note) => ({ ...note, row: note.id }))
  const setNotes = (rows: NoteRow[]) => setDraft({ base: own.memories, rows })
  const kept = notes.filter((note) => note.text.trim())
  const changed =
    kept.length !== own.memories.length ||
    kept.some((note, index) => note.text.trim() !== own.memories[index]?.text)

  return (
    <section className="space-y-2" aria-label={packageText.notes()}>
      <h4 className="text-xs font-medium text-secondary">{packageText.notes()}</h4>
      <p className="text-xs text-tertiary">{packageText.notesHint()}</p>
      {notes.map((note, index) => (
        <div key={note.row} className="flex items-start gap-2">
          <textarea
            rows={2}
            maxLength={MAX_CHARS}
            aria-label={packageText.note(index + 1)}
            className={`${fieldClass} max-h-40 min-h-14 min-w-0 flex-1 resize-none py-1.5 [field-sizing:content]`}
            value={note.text}
            disabled={save.isPending}
            onChange={(event) =>
              setNotes(
                notes.map((item) =>
                  item.row === note.row ? { ...item, text: event.target.value } : item,
                ),
              )
            }
          />
          <IconButton
            size="sm"
            label={packageText.removeNote(index + 1)}
            icon={<X aria-hidden />}
            disabled={save.isPending}
            onClick={() => setNotes(notes.filter((item) => item.row !== note.row))}
          />
        </div>
      ))}
      <div className="flex justify-between gap-2">
        <Button
          size="sm"
          variant="ghost"
          disabled={save.isPending || notes.length >= MAX_NOTES}
          onClick={() => setNotes([...notes, { text: '', row: crypto.randomUUID() }])}
        >
          {packageText.addNote()}
        </Button>
        <Button
          size="sm"
          variant="secondary"
          disabled={!changed || save.isPending}
          onClick={() =>
            save.mutate(
              {
                revision: own.revision,
                memories: kept.map(({ id, text }) => ({
                  ...(id ? { id } : {}),
                  text: text.trim(),
                })),
              },
              { onSuccess: () => setDraft(undefined) },
            )
          }
        >
          {save.isPending ? packageText.saving() : packageText.save()}
        </Button>
      </div>
    </section>
  )
}
