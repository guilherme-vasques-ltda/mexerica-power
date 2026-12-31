// "Where it came from": the pieces of the project a page reads.
import { Button } from '../../../components/ui/button'
import { toast } from '../../../components/ui/toast'
import { t } from '../../../i18n'

import type { WikiBlock, WikiPage, WikiSource } from '../../../../shared/mexerica/project-wiki.ts'

type Group = {
  kind: WikiSource['kind']
  label: string
  items: { key: string; label: string; mono?: boolean; source: WikiSource }[]
}

const kindKey = (source: WikiSource) => {
  if (source.kind === 'repo') return `repo:${source.repo}:${source.paths.join('|')}`
  if (source.kind === 'note') return `note:${source.id}`
  if (source.kind === 'deliverable') return `deliverable:${source.id}`
  if (source.kind === 'work') return `work:${source.sessionId}`

  return 'project'
}

export function WikiSources({
  page,
  blocks,
  projectName,
  onOpenConversation,
}: {
  page: WikiPage
  blocks: WikiBlock[]
  projectName?: string
  onOpenConversation?: (sessionId: string) => void
}) {
  const all = [...page.sources, ...blocks.flatMap((block) => block.sources)]
  const seen = new Set<string>()
  const unique = all.filter((source) => {
    const key = kindKey(source)

    if (seen.has(key)) return false
    seen.add(key)

    return true
  })

  if (unique.length === 0) return null

  const paths = unique.filter(
    (source): source is Extract<WikiSource, { kind: 'repo' }> => source.kind === 'repo',
  )
  const pathCount = paths.reduce((sum, source) => sum + Math.max(1, source.paths.length), 0)
  const groups: Group[] = []

  if (paths.length) {
    const seenFiles = new Set<string>()
    const files = paths
      .flatMap((source) =>
        source.paths.length
          ? source.paths.map((path) => ({
              key: `${source.repo}:${path}`,
              label: path,
              mono: true,
              source,
            }))
          : [{ key: source.repo, label: source.repo, mono: true, source }],
      )
      .filter((item) => {
        if (seenFiles.has(item.key)) return false
        seenFiles.add(item.key)

        return true
      })

    groups.push({
      kind: 'repo',
      label: pathCount > 1 ? t('Files') : t('File'),
      items: files,
    })
  }
  const project = unique.find((source) => source.kind === 'project')

  if (project)
    groups.push({
      kind: 'project',
      label: t('Project'),
      items: [{ key: 'project', label: projectName ?? t('Project'), source: project }],
    })
  const notes = unique.filter(
    (source): source is Extract<WikiSource, { kind: 'note' }> => source.kind === 'note',
  )

  if (notes.length)
    groups.push({
      kind: 'note',
      label: t('Decisions and notes'),
      items: notes.map((source) => ({
        key: source.id,
        label: t('Decision or note'),
        source,
      })),
    })
  const works = unique.filter(
    (source): source is Extract<WikiSource, { kind: 'work' }> => source.kind === 'work',
  )

  if (works.length)
    groups.push({
      kind: 'work',
      label: t('Tasks'),
      items: works.map((source) => ({
        key: source.sessionId,
        label: t('Task'),
        source,
      })),
    })
  const docs = unique.filter(
    (source): source is Extract<WikiSource, { kind: 'deliverable' }> =>
      source.kind === 'deliverable',
  )

  if (docs.length)
    groups.push({
      kind: 'deliverable',
      label: t('Documents'),
      items: docs.map((source) => ({
        key: source.id,
        label: t('Document'),
        source,
      })),
    })

  const open = (source: WikiSource) => {
    if (source.kind === 'work' && onOpenConversation) {
      onOpenConversation(source.sessionId)

      return
    }
    if (source.kind === 'note') toast.info(t('The decision opens in Decisions and notes.'))
    else if (source.kind === 'work') toast.info(t('The task opens in its conversation.'))
    else if (source.kind === 'deliverable')
      toast.info(t('The document opens in the project Library.'))
    else if (source.kind === 'repo')
      toast.info(t('The file opens on GitHub, in the version that was read.'))
  }

  return (
    <section className="mt-10 border-t border-line-control pt-5">
      <h2 className="text-[15px] font-semibold leading-[1.3] text-primary">
        {t('Where it came from')}
      </h2>
      <dl className="mt-2 grid grid-cols-[92px_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-[13px]">
        {groups.map((group) => (
          <div key={group.kind} className="contents">
            <dt className="pt-0.5 text-secondary">{group.label}</dt>
            <dd className="m-0 flex min-w-0 flex-wrap gap-x-1 gap-y-0.5">
              {group.items.map((item) => (
                <Button
                  key={item.key}
                  size="xs"
                  variant="ghost"
                  onClick={() => open(item.source)}
                  className={`h-auto max-w-full justify-start rounded-md px-1.5 py-0.5 text-[13px] leading-[1.5] font-normal whitespace-normal hover:text-link ${
                    item.mono ? 'font-mono text-[12px] break-words' : ''
                  }`}
                >
                  {item.label}
                </Button>
              ))}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  )
}
