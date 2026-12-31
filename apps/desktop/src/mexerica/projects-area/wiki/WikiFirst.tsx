// The first time of a book: empty, being written or failed before any page existed.
import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'

import { wikiErrorPhrase } from './errors'
import { WikiBlank } from './WikiBlank'
import { WikiFrame } from './WikiFrame'
import { Wheel } from './WikiGlyphs'
import { WikiWriting } from './WikiWriting'

import type { WikiAnswer } from '../../../../shared/mexerica/project-wiki.ts'
import type { ServerProject } from '../../projects/contract'
import type { ReactNode } from 'react'

export function WikiFirst({
  wiki,
  project,
  aside,
  bar,
  writerName,
  waitingComputer,
  stopping,
  refreshing,
  onRefresh,
  onStop,
  onOpenPage,
}: {
  wiki: WikiAnswer
  project: ServerProject
  aside: ReactNode
  bar: ReactNode
  /** The AI of this person that would write it. */
  writerName?: string
  waitingComputer?: string
  stopping?: boolean
  refreshing?: boolean
  onRefresh: () => void
  onStop: () => void
  onOpenPage: (pageId: string) => void
}) {
  if (wiki.state === 'failed')
    return (
      <WikiFrame aside={aside}>
        {bar}
        <div className="flex min-h-0 flex-1 overflow-y-auto">
          <WikiBlank
            icon={<Wheel chapters={8} current={() => false} size={64} />}
            title={wikiErrorPhrase(wiki.error)}
            action={
              wiki.canEdit ? (
                <Button size="sm" onClick={onRefresh} disabled={refreshing}>
                  {t('Try again')}
                </Button>
              ) : undefined
            }
          />
        </div>
      </WikiFrame>
    )

  if (wiki.state === 'running' || wiki.pending)
    return (
      <WikiFrame aside={aside}>
        {bar}
        <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto">
          <WikiWriting
            wiki={wiki}
            pages={wiki.pages}
            waitingComputer={waitingComputer}
            stopping={stopping}
            onStop={onStop}
            onOpenPage={onOpenPage}
          />
        </div>
      </WikiFrame>
    )

  const count = project.repos.length
  const body =
    count === 1
      ? t(
          'The project’s AI reads 1 repository, the decisions and the tasks and writes the chapters. You can read while it writes.',
        )
      : count > 1
        ? t(
            'The project’s AI reads {count} repositories, the decisions and the tasks and writes the chapters. You can read while it writes.',
            { count },
          )
        : t(
            'The project’s AI reads the repositories, the decisions and the tasks and writes the chapters. You can read while it writes.',
          )

  return (
    <WikiFrame aside={aside}>
      {bar}
      <div className="flex min-h-0 flex-1 overflow-y-auto">
        <WikiBlank
          icon={<Wheel chapters={8} current={() => false} size={64} />}
          title={t('This project has no Wiki yet')}
          body={body}
          action={
            wiki.canEdit ? (
              <div className="grid justify-items-center gap-3">
                <Button size="sm" onClick={onRefresh} disabled={refreshing}>
                  {t('Write the Wiki')}
                </Button>
                {writerName && (
                  <p className="text-[12.5px] text-tertiary">
                    {t('Who writes')}: {writerName}.{' '}
                    {t('Uses the plan of whoever turned on updates.')}
                  </p>
                )}
              </div>
            ) : undefined
          }
        />
      </div>
    </WikiFrame>
  )
}
