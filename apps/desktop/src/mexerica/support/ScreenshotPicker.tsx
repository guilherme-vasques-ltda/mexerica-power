import { useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { PrivateMediaPosition } from '../broadcast-mode/mediaLabel'
import { PrivateMedia } from '../broadcast-mode/PrivateMedia'

import { MAX_REPORT_IMAGES } from '../../../shared/mexerica/support'
import { prepareScreenshot } from './screenshots'

import type { Screenshot } from './screenshots'

/**
 * The screenshots the person adds to the card, each with its own mark: only a marked one leaves,
 * and only when they press Send.
 */
export function ScreenshotPicker({
  shots,
  budget,
  disabled,
  onChange,
}: {
  shots: Screenshot[]
  budget: number
  disabled: boolean
  onChange: (shots: Screenshot[]) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const [adding, setAdding] = useState(false)

  const add = async (files: FileList | null) => {
    const picked = Array.from(files ?? []).slice(0, MAX_REPORT_IMAGES - shots.length)

    if (picked.length === 0) return
    setAdding(true)
    const added: Screenshot[] = []

    for (const file of picked) {
      const prepared = await prepareScreenshot(file, budget)

      if (prepared) added.push({ ...prepared, id: crypto.randomUUID(), marked: true })
      else toast.error(t('This file could not be added as a screenshot.|support report'))
    }
    onChange([...shots, ...added])
    setAdding(false)
  }

  const remove = (shot: Screenshot) => {
    URL.revokeObjectURL(shot.url)
    onChange(shots.filter((entry) => entry.id !== shot.id))
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <div>
          <div className="text-[12.5px] font-medium text-main">
            {t('Screenshots|support report')}
          </div>
          <p className="text-[12px] text-secondary">
            {t('Only the images you mark are sent. Check each one first.|support report')}
          </p>
        </div>
        <Button
          variant="secondary"
          size="sm"
          disabled={disabled || adding || shots.length >= MAX_REPORT_IMAGES}
          onClick={() => input.current?.click()}
        >
          {t('Add screenshot|support report')}
        </Button>
        <input
          ref={input}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          multiple
          hidden
          onChange={(event) => {
            void add(event.currentTarget.files)
            event.currentTarget.value = ''
          }}
        />
      </div>
      {shots.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {shots.map((shot, index) => (
            <li
              key={shot.id}
              className="flex w-[148px] flex-col gap-1 rounded-lg border border-main p-1.5"
            >
              <PrivateMediaPosition value={shots.length > 1 ? index + 1 : undefined}>
                <PrivateMedia itemKey={`support:${shot.id}`} className="block w-full">
                  <img
                    src={shot.url}
                    alt={t('Screenshot {n}|support report', { n: index + 1 })}
                    className={`h-[84px] w-full rounded object-cover ${shot.marked ? '' : 'opacity-40'}`}
                  />
                </PrivateMedia>
              </PrivateMediaPosition>
              <label className="flex items-center gap-1.5 text-[12px] text-main">
                <input
                  type="checkbox"
                  checked={shot.marked}
                  disabled={disabled}
                  onChange={(event) =>
                    onChange(
                      shots.map((entry) =>
                        entry.id === shot.id
                          ? { ...entry, marked: event.currentTarget.checked }
                          : entry,
                      ),
                    )
                  }
                />
                {t('Send this image|support report')}
              </label>
              <button
                type="button"
                className="self-start text-[12px] text-secondary underline"
                disabled={disabled}
                onClick={() => remove(shot)}
              >
                {t('Remove|support report')}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
