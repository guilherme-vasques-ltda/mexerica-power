// Above the message box: which cited Agents are still answering, which wait for the person, and
// which could not answer (MEP-2961).
import { CircleAlert, Hand } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { ComposerNotice } from '../composer-notice/ComposerNotice'

import type { ProjectCast } from './cast'

export function CitedStatus({ cast }: { cast: ProjectCast }) {
  // The latest word on each Agent: an old failure goes once it is cited again.
  const latest = [...new Map(cast.answers.map((item) => [item.agentId, item])).values()]

  return latest.map((item) => {
    const name = cast.agents.find((agent) => agent.sessionId === item.agentId)?.name

    if (!name) return null
    if (item.state === 'running')
      return (
        <p key={item.agentId} role="status" className="px-1 pb-1.5 text-[12px] text-secondary">
          {t('{name} is answering…', { name })}
        </p>
      )

    return (
      <ComposerNotice
        key={item.agentId}
        icon={item.state === 'waiting' ? Hand : CircleAlert}
        tone={item.state === 'waiting' ? 'warning' : 'error'}
        announce="status"
        title={
          item.state === 'waiting'
            ? t('{name} is waiting for you', { name })
            : t('{name} could not answer', { name })
        }
        actions={
          item.sessionId && (
            <Button size="xs" variant="secondary" onClick={() => cast.open(item.sessionId)}>
              {t('Open')}
            </Button>
          )
        }
      />
    )
  })
}
