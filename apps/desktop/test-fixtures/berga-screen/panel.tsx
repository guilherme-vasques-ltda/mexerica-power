// Stands in for AgentPanel in the menu scenes (see the preview's vite config): the real
// transcript and message box, without the app behind them.
import { useEffect, useState } from 'react'

import { ChatColumn } from '../../src/components/agent/panel/ChatColumn'
import { Composer } from '../../src/components/agent/panel/Composer'
import { Conversation } from '../../src/components/agent/panel/Conversation'
import { t } from '../../src/i18n'

import { modelSession, runtimeControl, runtimeState } from './menu-samples'
import { transcript } from './samples'

import type { Tab } from '../../src/components/agent/panel/model'

const tab = {
  id: 'tab',
  sessionId: 'berga',
  title: 'Berga',
  berga: true,
  messages: transcript('chat'),
  streaming: false,
  connected: true,
} as unknown as Tab

export function AgentPanel({ onTitleChange }: { onTitleChange: (...heading: unknown[]) => void }) {
  const [composer, setComposer] = useState<HTMLDivElement | null>(null)

  useEffect(() => {
    onTitleChange('Berga', 'berga', 'claude-code', true, runtimeControl.value?.id, true, true)
  }, [onTitleChange])

  return (
    <div className="relative grid min-h-0 min-w-0 flex-1 grid-cols-1 grid-rows-[1fr_auto]">
      <div className="col-start-1 row-start-1 flex min-h-0 flex-col overflow-hidden">
        <Conversation tab={tab} teamId="team" composer={composer} onOpenNuphosLink={() => true} />
      </div>
      <div ref={setComposer} className="col-start-1 row-start-2 z-10">
        <ChatColumn>
          <Composer
            placeholder={t('Ask Berga')}
            modelSession={modelSession}
            runtimeState={runtimeState}
            runtimeControl={runtimeControl}
            onSend={() => true}
            onStop={() => {}}
          />
        </ChatColumn>
      </div>
    </div>
  )
}
