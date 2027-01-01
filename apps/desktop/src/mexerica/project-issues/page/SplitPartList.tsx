// The suggested parts: ticked, retitled or added to before they are created.
import { Check, LoaderCircle, Plus } from 'lucide-react'

import { Button } from '../../../components/ui/button'
import { Checkbox } from '../../../components/ui/checkbox'
import { InputGroup, InputGroupInput } from '../../../components/ui/input-group'
import { t } from '../../../i18n'

import { newPart } from './createParts'

import type { Part } from './createParts'

function State({ part, busy, starting }: { part: Part; busy: boolean; starting: boolean }) {
  if (part.failed)
    return (
      <span className="shrink-0 text-[12.5px] text-status-danger">
        {part.failed === 'create' ? t('Not created') : t('Task not started')}
      </span>
    )
  if (part.created && (!starting || part.started))
    return (
      <span className="flex shrink-0 items-center gap-1 text-[12.5px] text-status-success">
        <Check className="h-4 w-4" aria-hidden />
        {part.created.identifier}
      </span>
    )
  if (busy && part.chosen)
    return (
      <LoaderCircle
        className="h-4 w-4 shrink-0 animate-spin text-tertiary motion-reduce:animate-none"
        aria-hidden
      />
    )

  return null
}

export function SplitPartList({
  parts,
  onChange,
  busy,
  locked,
  starting,
}: {
  parts: Part[]
  onChange: (parts: Part[]) => void
  busy: boolean
  /** Once creating began, the list is what was asked for and no longer changes. */
  locked: boolean
  starting: boolean
}) {
  const set = (id: string, changes: Partial<Part>) =>
    onChange(parts.map((part) => (part.id === id ? { ...part, ...changes } : part)))

  return (
    <>
      <ul className="grid gap-0.5">
        {parts.map((part, index) => (
          <li key={part.id} className="flex min-h-11 items-center gap-2.5">
            <InputGroup className="-ms-2 flex min-w-0 flex-1 rounded-lg hover:bg-state-hover">
              <InputGroupInput
                aria-label={t('Title of part {number}', { number: index + 1 })}
                dir="auto"
                maxLength={200}
                autoFocus={!part.title}
                readOnly={locked}
                value={part.title}
                onChange={(event) => set(part.id, { title: event.target.value })}
                className="px-2 py-1.5 text-[13.5px] text-main"
              />
            </InputGroup>
            <State part={part} busy={busy} starting={starting} />
            <Checkbox
              aria-label={t('Create “{title}”', { title: part.title })}
              checked={part.chosen}
              disabled={locked}
              onCheckedChange={(chosen) => set(part.id, { chosen })}
            />
          </li>
        ))}
      </ul>
      {!locked && (
        <Button variant="ghost" size="sm" onClick={() => onChange([...parts, newPart('')])}>
          <Plus className="h-4 w-4" aria-hidden />
          {t('Add a part')}
        </Button>
      )}
    </>
  )
}
