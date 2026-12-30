// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useEffect, useRef, useState } from 'react'

import { openInApp } from '../../app/workspace/openInApp'
import { sessionMentionUrl } from '../../components/agent/panel/composerMention'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { locale, t } from '../../i18n'
import { leaveSettings } from '../settings-link/leaveGuard'

import { ReadStatus } from './Controls'
import { useCenterRead, useCenterWrite } from './queries'

import type { CenterCommand, Governance } from './contract'
import type { Owner } from './queries'
import type { AgentMemoryScope } from '../../api'

export function origin(value: Governance['origin']) {
  return { saved: t('Saved'), legacy: t('Legacy'), human: t('Human'), review: t('Reviews') }[value]
}

export function History({
  owner,
  scope,
  id,
}: {
  owner: Owner
  scope: AgentMemoryScope
  id: string
}) {
  const versions = useCenterRead(owner, { op: 'history', scope, id })
  const mark = useCenterWrite<Extract<CenterCommand, { op: 'reviewConsultation' }>>(owner)
  const [expanded, setExpanded] = useState<number>()
  const [opening, setOpening] = useState(false)
  const live = useRef(false)

  useEffect(() => {
    live.current = true

    return () => {
      live.current = false
    }
  }, [])

  async function open(revision: number, sessionId: string) {
    if (!live.current) return
    setOpening(true)
    const latest = await versions.refetch()

    if (!live.current) return
    setOpening(false)
    const row = latest.data?.history.find((item) => item.revision === revision)

    if (latest.isError || !row?.consultations?.some((entry) => entry.sessionId === sessionId)) {
      toast.error(t('Conversation unavailable'))

      return
    }
    openInApp(sessionMentionUrl(owner.teamId, sessionId))
  }

  if (versions.isError || !versions.data) return <ReadStatus query={versions} />
  if (!versions.data.history.length)
    return <p className="text-secondary">{t('No previous versions.')}</p>

  return (
    <ol className="space-y-2">
      {versions.data.history.map(({ revision, at, text, origin: source, consultations }) => (
        <li key={revision} className="space-y-1 rounded-lg bg-surface-sunken p-2.5">
          <div className="text-xs text-secondary">
            {origin(source)} · {new Date(at).toLocaleString(locale)}
          </div>
          <p className="whitespace-pre-wrap break-words">{text}</p>
          {scope === 'personal' && Boolean(consultations?.length) && (
            <>
              <Button
                variant="ghost"
                size="xs"
                aria-expanded={expanded === revision}
                onClick={() => setExpanded(expanded === revision ? undefined : revision)}
              >
                {t('Review earlier conversations')}
              </Button>
              {expanded === revision && (
                <div className="space-y-2 ps-2">
                  <p className="text-xs text-secondary">{t('Consulted before the correction')}</p>
                  <ul className="space-y-2">
                    {consultations?.map((item) => (
                      <li key={item.sessionId} className="space-y-0.5">
                        <p className="break-words font-medium">{item.title || t('Untitled')}</p>
                        <time className="text-xs text-tertiary" dateTime={item.at}>
                          {new Date(item.at).toLocaleString(locale)}
                        </time>
                        <div className="flex flex-wrap items-center gap-1">
                          <Button
                            variant="ghost"
                            size="xs"
                            disabled={opening}
                            onClick={() => leaveSettings(() => void open(revision, item.sessionId))}
                          >
                            {t('Open')}
                          </Button>
                          {item.reviewed ? (
                            <span className="text-xs text-secondary">{t('Reviewed')}</span>
                          ) : (
                            <Button
                              variant="ghost"
                              size="xs"
                              disabled={mark.isPending}
                              onClick={() =>
                                mark.mutate({
                                  op: 'reviewConsultation',
                                  id,
                                  revision,
                                  sessionId: item.sessionId,
                                })
                              }
                            >
                              {t('Mark as reviewed')}
                            </Button>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}
        </li>
      ))}
      {versions.data.consultationsUnavailable && (
        <li>
          <ReadStatus query={{ isError: true, refetch: versions.refetch }} />
        </li>
      )}
    </ol>
  )
}
