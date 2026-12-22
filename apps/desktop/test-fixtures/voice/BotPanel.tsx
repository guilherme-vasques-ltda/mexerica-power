import { Cpu, FolderOpen } from 'lucide-react'

import {
  SummaryMenuNote,
  SummaryRow,
  SummarySection,
} from '../../src/components/agent/summary/ChatSummaryRows'
import { CurrentUserContext } from '../../src/hooks/useCurrentUser'
import { t } from '../../src/i18n'
import { BotToolsSection } from '../../src/mexerica/bot-tools/BotToolsSection'
import { BotAudioToolsSection } from '../../src/mexerica/voice/BotAudioToolsSection'
import { BotVoiceSection } from '../../src/mexerica/voice/BotVoiceSection'

export function BotPanel({ wide }: { wide: boolean }) {
  return (
    <CurrentUserContext.Provider value={{ id: 'u1' } as never}>
      <div className="flex min-h-screen justify-end bg-main text-main">
        <aside
          className={`flex flex-col gap-3 border-l border-main px-3.5 py-3 ${wide ? 'w-[440px]' : 'w-[304px]'}`}
        >
          <SummarySection title={t('Where it runs')}>
            <SummaryRow
              icon={<Cpu className="size-3.5" strokeWidth={1.8} />}
              label={t('AI used')}
              note={<SummaryMenuNote>Gemini Neon · Alto</SummaryMenuNote>}
            />
          </SummarySection>
          <SummarySection title={t('Files')}>
            <SummaryRow
              icon={<FolderOpen className="size-3.5" strokeWidth={1.8} />}
              label={t('Files')}
              note="0 B"
            />
          </SummarySection>
          <BotVoiceSection teamId="t1" bot="b1" owned />
          <BotAudioToolsSection teamId="t1" bot="b2" owned />
          <BotToolsSection teamId="t1" bot="b3" owned />
        </aside>
      </div>
    </CurrentUserContext.Provider>
  )
}
