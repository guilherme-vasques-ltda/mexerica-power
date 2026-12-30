import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { MeetingAgendaEditor } from './MeetingAgenda'
import { useBrief } from './useBrief'
import { useMeetingAgenda } from './useMeetingAgenda'

import type { BriefScope } from './brief-model'

/** The band above the tower: only what may interrupt now, and nothing while held. */
export function UrgentNotices({
  teamId,
  userId,
  onOpenSession,
}: BriefScope & { onOpenSession: (sessionId: string) => void }) {
  const agenda = useMeetingAgenda({ teamId, userId })
  const { brief, note } = useBrief({ teamId, userId })
  const urgent = (brief.data?.items ?? []).filter((item) => item.urgent)

  if (!urgent.length && !agenda.draft) return null

  function open(id: string, sessionId: string) {
    note.mutate({ kind: 'opened', id })
    onOpenSession(sessionId)
  }

  return (
    <>
      {urgent.length > 0 && (
        <section
          aria-label={t('Needs you now')}
          className="mx-4 mb-2 rounded-lg border border-status-attention/40 bg-status-attention/10 px-3 py-2 @[40rem]:mx-5"
        >
          <h2 className="text-[12px] font-semibold text-primary">{t('Needs you now')}</h2>
          <ul className="mt-1 flex flex-col gap-1">
            {urgent.map(({ id, title, detail, sessionId, meetingAgenda }) => (
              <li key={id} className="flex flex-wrap items-center gap-2 text-[12.5px]">
                <span className="min-w-0 flex-1">
                  <span className="font-medium text-primary">{title}</span>
                  {detail && <span className="text-secondary"> · {detail}</span>}
                </span>
                {meetingAgenda && (
                  <Button
                    size="xs"
                    variant="secondary"
                    disabled={agenda.pending}
                    onClick={() => agenda.open(meetingAgenda)}
                  >
                    {meetingAgenda.label}
                  </Button>
                )}
                {sessionId && (
                  <Button size="xs" onClick={() => open(id, sessionId)}>
                    {t('Open')}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {agenda.draft && (
        <MeetingAgendaEditor key={agenda.draft.id} {...agenda} draft={agenda.draft} />
      )}
    </>
  )
}
