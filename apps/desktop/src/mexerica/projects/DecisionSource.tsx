import { useQuery } from '@tanstack/react-query'
import { Leaf } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { DecisionCheck } from '../projects-area/deliverables/DecisionCheck'

import { decisionQuery, decisionRefused } from './decision-queries'
import { DecisionEditor } from './DecisionEditor'
import { DecisionAudience, Revision } from './DecisionRevision'
import { useCapability } from './queries'

import type { DecisionScope } from './decision-queries'

export function DecisionSource({
  scope,
  decisionId,
  version,
  prepare,
  onOpenSource,
}: {
  scope: DecisionScope
  decisionId: string
  version?: number
  prepare?: boolean
  onOpenSource?: () => void
}) {
  const [showHistory, setShowHistory] = useState(false)
  const [editor, setEditor] = useState<number | undefined>(prepare ? 0 : undefined)
  const [seeCurrent, setSeeCurrent] = useState(false)
  const checks = useCapability(scope.teamId, 'decisionDeliveryChecks')
  const writes = useCapability(scope.teamId, 'decisionWrites')
  const query = useQuery(decisionQuery(scope, decisionId, showHistory), queryClient)
  const data = query.data
  const deadline = data?.current.decision?.conditions.find((field) => field.kind === 'deadline')

  // Reading again, or a change by someone else, must not close an editor with typed text.
  const editing = editor !== undefined && !decisionRefused(query.error)
  const replaced =
    version !== undefined && version !== data?.current.version && !seeCurrent && !editing

  if (query.isPending || (query.isFetching && !editing)) return <p role="status">{t('Loading…')}</p>
  if ((query.isError && !editing) || !data)
    return (
      <div className="space-y-2">
        <p>{t('This decision is unavailable.')}</p>
        <Button variant="secondary" size="sm" onClick={() => void query.refetch()}>
          {t('Try again')}
        </Button>
      </div>
    )

  return (
    <section className="space-y-3 rounded-xl bg-surface-sheet p-3 text-[13px]">
      <div className="flex items-center gap-2">
        <Leaf aria-hidden className="size-4 text-link" />
        <DecisionAudience teamId={scope.teamId} project={data.project} />
      </div>
      {replaced ? (
        <>
          <p className="text-secondary">{t('This decision was replaced.')}</p>
          <Button size="sm" onClick={() => setSeeCurrent(true)}>
            {t('View current decision')}
          </Button>
        </>
      ) : (
        <>
          <Revision teamId={scope.teamId} value={data.current} />
          <div className="flex flex-wrap gap-2">
            {onOpenSource && (
              <Button size="sm" variant="ghost" onClick={onOpenSource}>
                {t('Open in Wiki')}
              </Button>
            )}
            {checks && deadline?.value.kind === 'instant' && (
              <DecisionCheck
                key={JSON.stringify([
                  scope.teamId,
                  scope.userId,
                  scope.projectId,
                  decisionId,
                  data.current.version,
                ])}
                scope={scope}
                decisionId={decisionId}
                revision={data.current}
              />
            )}
            {writes && data.canEdit && (
              <Button size="sm" variant="secondary" onClick={() => setEditor(0)}>
                {t('Edit decision')}
              </Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              aria-expanded={showHistory}
              onClick={() => setShowHistory(!showHistory)}
            >
              {t('History')}
            </Button>
          </div>
          {showHistory && (
            <div className="space-y-3">
              {data.history?.length === 0 && (
                <p className="text-secondary">{t('No earlier versions.')}</p>
              )}
              {data.history?.map((entry) => (
                <div key={entry.version} className="space-y-2 rounded-lg bg-surface-sunken p-2.5">
                  <Revision teamId={scope.teamId} value={entry} />
                  {writes && data.canEdit && (
                    <Button size="sm" variant="ghost" onClick={() => setEditor(entry.version)}>
                      {t('Restore version')}
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}
          {editor !== undefined && writes && data.canEdit && (
            <DecisionEditor
              scope={scope}
              decisionId={decisionId}
              current={data.current}
              restoreVersion={editor || undefined}
              onClose={() => setEditor(undefined)}
            />
          )}
        </>
      )}
    </section>
  )
}
