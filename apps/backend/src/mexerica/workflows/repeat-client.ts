import type { TeamAuthVariables } from '@/mexerica/projects/route-env'
import type { Context } from 'hono'

const FIRST_DESKTOP_REPEAT_CHECK_MINOR = 187

export type RepeatMode = 'confirm' | 'legacy-desktop'

export function workflowRepeatMode(c: Context<{ Variables: TeamAuthVariables }>): RepeatMode {
  if (
    !c.get('sessionId') ||
    c.get('cliToken') ||
    c.get('agentRun') ||
    c.get('previewConversationOwnerUserId') ||
    c.get('reservedObserver') !== undefined ||
    c.req.header('x-atlas-workflow-repeat-check') !== undefined
  )
    return 'confirm'
  const client = c.req.header('x-atlas-client') ?? ''
  const desktop = /^nuphos-desktop\/0\.(0|[1-9]\d{0,2})\.(?:0|[1-9]\d*)$/u.exec(client)

  return desktop && Number(desktop[1]) < FIRST_DESKTOP_REPEAT_CHECK_MINOR
    ? 'legacy-desktop'
    : 'confirm'
}
