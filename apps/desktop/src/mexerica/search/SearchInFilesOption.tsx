import { useEffect } from 'react'

import { Kbd } from '../../components/ui/kbd'
import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'
import { isMac } from '../../lib/platform'

import { setSearchInFiles, useSearchInFiles } from './searchInFiles'

const NAMED = 3

/** Under the chips: also look inside the PDFs and .zip files, when the server can. */
export function SearchInFilesOption() {
  const { chosen, offered } = useSearchInFiles()

  // Tab walks the chips here, so the keyboard turns the option on and off by its shortcut.
  useEffect(() => {
    if (!offered) return
    const onKey = (event: KeyboardEvent) => {
      const mod = isMac ? event.metaKey : event.ctrlKey

      if (!mod || !event.shiftKey || event.altKey || event.key.toLowerCase() !== 'f') return
      event.preventDefault()
      setSearchInFiles(!chosen)
    }

    window.addEventListener('keydown', onKey)

    return () => window.removeEventListener('keydown', onKey)
  }, [chosen, offered])

  if (!offered) return null
  const label = t('Also search inside files')

  return (
    <div
      className="flex shrink-0 items-center gap-3 px-4 pb-2"
      // The field keeps the focus, so the arrows go on choosing results.
      onMouseDown={(event) => event.preventDefault()}
    >
      <div className="min-w-0 flex-1 text-xs">
        <div className="text-secondary">{label}</div>
        {chosen && (
          <div className="text-tertiary">
            {t('Only PDFs and .zip files sent since the search began to read them.')}
          </div>
        )}
      </div>
      <Kbd combo="mod+shift+f" />
      <Switch checked={chosen} onChange={setSearchInFiles} label={label} />
    </div>
  )
}

/** The files the search could not look inside, so "not found" is never said of them. */
export function UnreadFiles({ names }: { names: readonly string[] }) {
  if (!names.length) return null
  const rest = names.length - NAMED
  const named = names.slice(0, NAMED).join(', ')

  return (
    <p role="status" className="px-2.5 py-1.5 text-xs break-words text-tertiary">
      {t('Could not read inside these files: {files}', {
        files: rest > 0 ? `${named} ${t('+{count} more', { count: rest })}` : named,
      })}
    </p>
  )
}
