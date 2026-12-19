import { useState } from 'react'

import { Button } from '../../components/ui/button'

import { Block, Loaded } from './parts'
import { adminText } from './text'
import { useAdminXBot } from './use-admin'

import type { XBotState } from './contract'

function stateLine({ status, username }: XBotState): string {
  if (status === 'connected') return `${adminText('xBotConnected')} @${username}`
  if (status === 'needs_reconnect') return adminText('xBotNeedsReconnect')

  return adminText('xBotNotConnected')
}

/** The @mexericabot connection on X, and the button that opens the browser to connect it. */
export function XBotBlock() {
  const query = useAdminXBot()
  const [note, setNote] = useState<'opened' | 'failed' | null>(null)
  const [busy, setBusy] = useState(false)

  async function connect() {
    setBusy(true)
    try {
      await window.api.mexericaAdminXBotConnect()
      setNote('opened')
    } catch {
      setNote('failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Block title={adminText('xBotTitle')} hint={adminText('xBotHint')}>
      <Loaded query={query}>
        {(bot) =>
          bot.configured ? (
            <div className="flex flex-wrap items-center gap-3 text-[12.5px] text-main">
              <span>{stateLine(bot)}</span>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={busy}
                onClick={() => void connect()}
              >
                {adminText(bot.status === 'connected' ? 'xBotReconnect' : 'xBotConnect')}
              </Button>
              {note && (
                <span className="text-tertiary">
                  {adminText(note === 'opened' ? 'xBotOpened' : 'xBotFailed')}
                </span>
              )}
            </div>
          ) : (
            <p className="text-[12.5px] text-tertiary">{adminText('xBotNotConfigured')}</p>
          )
        }
      </Loaded>
    </Block>
  )
}
