import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'

import { setSearchInFiles, useSearchInFiles } from './searchInFiles'

const NAMED = 3

/** Under the chips: also look inside the PDFs, when the server can. */
export function SearchInFilesOption() {
  const { chosen, offered } = useSearchInFiles()

  if (!offered) return null
  const label = t('Also search inside PDFs')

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
            {t('Only PDFs sent in conversations since this option arrived.')}
          </div>
        )}
      </div>
      <Switch checked={chosen} onChange={setSearchInFiles} label={label} />
    </div>
  )
}

/** The PDFs the search could not look inside, so "not found" is never said of them. */
export function UnreadFiles({ names }: { names: readonly string[] }) {
  if (!names.length) return null
  const rest = names.length - NAMED
  const named = names.slice(0, NAMED).join(', ')

  return (
    <p role="status" className="px-2.5 py-1.5 text-xs break-words text-tertiary">
      {t('Could not read inside these PDFs: {files}', {
        files: rest > 0 ? `${named} ${t('+{count} more', { count: rest })}` : named,
      })}
    </p>
  )
}
