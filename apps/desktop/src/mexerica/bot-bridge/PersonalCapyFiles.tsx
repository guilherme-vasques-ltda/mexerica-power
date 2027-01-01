import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { fileKind } from '../files/fileKind'
import { size } from '../files/labels'

import type { SavingCapyFile } from './personal-capy-saving'
import type { CapyFilePage, History } from './personal-capy-queries'

export function CapyFileSummary({ name, bytes }: { name: string; bytes: number }) {
  const { Icon, color } = fileKind(name)

  return (
    <>
      <Icon aria-hidden strokeWidth={1.5} className={`size-6 shrink-0 ${color}`} />
      <span className="min-w-0 flex-1">
        <span dir="auto" title={name} className="block truncate font-medium text-main">
          {name}
        </span>
        <span className="block text-[12px] text-secondary">{size(bytes)}</span>
      </span>
    </>
  )
}

/** The files a Captain delivered with one message, each with its own way into the Drive. */
export function CapyMessageFiles({
  message,
  page,
  files,
}: {
  message: History['items'][number]
  page: CapyFilePage
  files: SavingCapyFile
}) {
  return (
    <ul className="w-[420px] max-w-full space-y-1">
      {message.files!.map((file) => {
        const delivery = { message, file, page }
        const saved = files.savedId(delivery)

        return (
          <li
            key={file.id}
            className="flex items-center gap-2 rounded-xl border border-line-control px-3 py-2"
          >
            <CapyFileSummary name={file.name} bytes={file.size} />
            <Button
              size="xs"
              variant="secondary"
              // A copy already made keeps opening; a new one needs the conversation.
              disabled={!saved && files.lost}
              aria-label={
                saved
                  ? t('Open {name} in Drive', { name: file.name })
                  : t('Save {name} to Drive', { name: file.name })
              }
              aria-busy={files.opening(delivery)}
              onClick={() => void files.open(delivery)}
            >
              {files.opening(delivery)
                ? t('Opening…')
                : saved
                  ? t('Open in Drive')
                  : t('Save to Drive')}
            </Button>
          </li>
        )
      })}
    </ul>
  )
}
