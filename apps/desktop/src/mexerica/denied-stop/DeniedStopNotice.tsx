import { getToolLabel } from '../../components/agent/panel/toolPartUtils'
import { t } from '../../i18n'

import { stoppedAfterDenial } from './deniedStop'

import type { Part } from '../../components/agent/panel/parts'
import type { ReactNode } from 'react'

/** A finished turn that ended on a refused tool, with nothing said after it, says so. */
export function withDeniedStopNotice(
  body: ReactNode[],
  parts: readonly Part[],
  streaming: boolean,
): ReactNode[] {
  const denied = streaming ? null : stoppedAfterDenial(parts)

  if (!denied) return body
  const action = getToolLabel(denied).trim()

  return [
    ...body,
    <p key="denied-stop" role="status" className="text-[12.5px] leading-5 text-secondary">
      {action
        ? t('The engine stopped after a tool was denied ("{action}").', { action })
        : t('The engine stopped after a tool was denied.')}{' '}
      {t('Ask again in another way, or allow the tool when it asks.')}
    </p>,
  ]
}
