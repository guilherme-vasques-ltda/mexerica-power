import { X } from 'lucide-react'
import { useState } from 'react'

import { SummarySection } from '../../components/agent/summary/SummarySection'
import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { fieldClass } from '../../components/ui/input-group'

import { isNewer } from './contract'
import { Requirements } from './Requirements'
import { packageText } from './texts'
import {
  useBotPackage,
  useBotPackages,
  useSaveNotes,
  useUpdateBotPackage,
} from './use-bot-packages'

import type { BotPackage, PackageNote } from './contract'

const MAX_NOTES = 60
const MAX_CHARS = 500

/** The package a Bot came from, for its owner: update, connections, commands and starting notes. */
export function BotPackageSection({
  teamId,
  bot,
  owned,
}: {
  teamId: string
  bot: string
  owned: boolean
}) {
  const read = useBotPackage(teamId, bot, owned)
  const offered = useBotPackages()
  const update = useUpdateBotPackage(teamId)
  const own = read.data

  if (!owned) return null
  if (read.isError)
    return (
      <SummarySection title={packageText.section()}>
        <div role="alert" className="flex items-center justify-between gap-3 text-xs">
          {packageText.readFailed()}
          <Button size="sm" variant="secondary" onClick={() => void read.refetch()}>
            {packageText.retry()}
          </Button>
        </div>
      </SummarySection>
    )
  if (!own) return null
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
        {own.requirements.length > 0 && <Requirements teamId={teamId} rows={own.requirements} />}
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
        <Notes key={own.revision} teamId={teamId} bot={bot} own={own} />
      </div>
    </SummarySection>
  )
}

function Notes({ teamId, bot, own }: { teamId: string; bot: string; own: BotPackage }) {
  const save = useSaveNotes(teamId, bot)
  const [notes, setNotes] = useState<(PackageNote & { row: string })[]>(() =>
    own.memories.map(({ id, text }) => ({ id, text, row: id })),
  )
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
            className={`${fieldClass} min-w-0 flex-1 resize-y py-1.5`}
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
            save.mutate({
              revision: own.revision,
              memories: kept.map(({ id, text }) => ({ ...(id ? { id } : {}), text: text.trim() })),
            })
          }
        >
          {save.isPending ? packageText.saving() : packageText.save()}
        </Button>
      </div>
    </section>
  )
}
