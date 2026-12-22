import { Button } from '../../components/ui/button'

import { sky } from './copy.ts'

import type { OpenKey } from './copy.open.ts'
import type { SkyKey } from './copy.ts'
import type { OpenRefusal } from './useOpenNotice.ts'

type Action = 'retry' | 'reconnect' | 'settings' | 'restart' | 'close'

const NOTICE: Record<OpenRefusal, { text: OpenKey; action: Action }> = {
  offline: { text: 'This Mac is not connected to Mexerica.', action: 'reconnect' },
  busy: {
    text: 'Skyberga is already open on this Mac. Stop it in its panel, then try again.',
    action: 'retry',
  },
  off: { text: 'Skyberga is off on this Mac.', action: 'settings' },
  not_offered: {
    text: 'Skyberga is turned off on this server. Ask whoever runs it to turn it on.',
    action: 'close',
  },
  not_seen: {
    text: 'Mexerica cannot use this Mac in this conversation yet. Check that it is the computer chosen here.',
    action: 'retry',
  },
  unreachable: {
    text: 'Mexerica did not answer. This notice goes away when it does.',
    action: 'retry',
  },
  failed: { text: 'Skyberga did not open.', action: 'retry' },
  bridge: {
    text: 'This window lost contact with the app. Restart Mexerica to use Skyberga.',
    action: 'restart',
  },
}

const LABEL: Record<Action, SkyKey> = {
  retry: 'Try again',
  reconnect: 'Reconnect',
  settings: 'Open Settings',
  restart: 'Restart Mexerica',
  close: 'Close',
}

/** What kept Skyberga from opening, in the place of its button, with the one step that helps. */
export function OpenNotice({
  reason,
  actions,
}: {
  reason: OpenRefusal
  actions: Record<Action, () => void>
}) {
  const { text, action } = NOTICE[reason]

  return (
    <>
      <span role="alert" className="min-w-0 text-xs text-status-danger">
        {sky(text)}
      </span>
      <Button variant="secondary" size="xs" className="shrink-0" onClick={() => actions[action]()}>
        {sky(LABEL[action])}
      </Button>
    </>
  )
}
