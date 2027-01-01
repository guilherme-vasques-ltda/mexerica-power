// "Where it came from": the files, notes, documents and Trabalhos a page was written from, each
// opening where it lives.
import { useQuery } from '@tanstack/react-query'

import { Button } from '../../../components/ui/button'
import { useCurrentUser } from '../../../hooks/useCurrentUser'
import { t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'
import { openDeliverablesPage } from '../deliverables/navigation'
import { deliverablesListQuery } from '../deliverables/queries'
import { stateLabel } from '../model'

import { fileUrl } from './address'

import type { WikiBlock, WikiPage, WikiSource } from '../../../../shared/mexerica/project-wiki.ts'
import type { ProjectNote, ServerProject } from '../../projects/contract'
import type { AreaTask } from '../model'

type Item = { key: string; label: string; state?: string; path?: boolean; open?: () => void }

const from = <Kind extends WikiSource['kind']>(sources: WikiSource[], kind: Kind) =>
  sources.filter((source): source is Extract<WikiSource, { kind: Kind }> => source.kind === kind)

export function WikiSources({
  teamId,
  project,
  page,
  blocks,
  notes,
  tasks,
  onOpenNote,
  onOpenConversation,
}: {
  teamId: string
  project: Pick<ServerProject, 'id' | 'name' | 'repos'>
  page: WikiPage
  blocks: WikiBlock[]
  notes: ProjectNote[]
  tasks: AreaTask[]
  onOpenNote: (note?: ProjectNote) => void
  onOpenConversation?: (sessionId: string) => void
}) {
  const userId = useCurrentUser()?.id ?? ''
  const sources = [page, ...blocks].flatMap((row) => row.sources)
  const documents = from(sources, 'deliverable')
  const { data: known = [] } = useQuery(
    {
      ...deliverablesListQuery(teamId, userId, project.id),
      enabled: Boolean(userId) && documents.length > 0,
    },
    queryClient,
  )
  // A part without paths only says what else was read while it was being written.
  const cited = sources.filter(
    (source) => source.kind !== 'repo' || source.paths.length > 0 || page.sources.includes(source),
  )
  const files = from(cited, 'repo').flatMap(({ repo, paths }): Item[] =>
    (paths.length ? paths : ['']).map((path) => ({
      key: `${repo}:${path}`,
      label: path || repo,
      path: true,
      open: () => void window.api?.appOpenExternal?.(fileUrl(project, repo, path)),
    })),
  )
  const groups: { label: string; items: Item[] }[] = [
    {
      label: t('Decisions and notes'),
      items: from(sources, 'note').map(({ id }) => {
        const note = notes.find((row) => row.id === id)

        return {
          key: id,
          label: note?.text.split('\n')[0] ?? t('Decision or note'),
          open: () => onOpenNote(note),
        }
      }),
    },
    {
      label: t('Tasks'),
      items: from(sources, 'work').map(({ sessionId }) => {
        const task = tasks.find((row) => row.sessionId === sessionId)

        return {
          key: sessionId,
          label: task?.title ?? t('Task'),
          ...(task ? { state: stateLabel(task.state) } : {}),
          open: () => onOpenConversation?.(sessionId),
        }
      }),
    },
    {
      label: t('Documents'),
      items: documents.map(({ id }) => ({
        key: id,
        label: known.find((row) => row.id === id)?.title ?? t('Document'),
        open: () => openDeliverablesPage(teamId, project.id, id),
      })),
    },
    {
      label: t('Project'),
      items: from(sources, 'project').map(() => ({ key: 'project', label: project.name })),
    },
    { label: files.length > 1 ? t('Files') : t('File'), items: files },
  ]
    .map((group) => ({
      ...group,
      items: [...new Map(group.items.map((item) => [item.key, item])).values()],
    }))
    .filter((group) => group.items.length > 0)

  if (groups.length === 0) return null

  return (
    <section className="mt-10 border-t border-line-control pt-5">
      <h2 className="text-[15px] font-semibold leading-[1.3] text-primary">
        {t('Where it came from')}
      </h2>
      <dl className="mt-2 grid grid-cols-[92px_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-[13px]">
        {groups.map((group) => (
          <div key={group.label} className="contents">
            <dt className="pt-0.5 text-secondary">{group.label}</dt>
            <dd className="m-0 flex min-w-0 flex-wrap gap-x-1 gap-y-0.5">
              {group.items.map((item) =>
                item.open ? (
                  <Button
                    key={item.key}
                    size="xs"
                    variant="ghost"
                    onClick={item.open}
                    className={`h-auto max-w-full justify-start rounded-md px-1.5 py-0.5 text-start text-[13px] leading-[1.5] font-normal whitespace-normal hover:text-link ${
                      item.path ? 'font-mono text-[12px] break-all' : ''
                    }`}
                  >
                    {item.label}
                    {item.state && <span className="text-tertiary"> · {item.state}</span>}
                  </Button>
                ) : (
                  <span key={item.key} className="px-1.5 py-0.5 leading-[1.5]">
                    {item.label}
                  </span>
                ),
              )}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  )
}
