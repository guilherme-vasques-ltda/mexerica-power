// A step an automatic turn was refused and Full Access would allow: what happened, in the words of the
// server, the command when it was one, and the way to the option that lets the Agent do it.
import { Lock } from 'lucide-react'
import { useContext } from 'react'

import { CardConversationContext } from '../../components/agent/panel/connectCardContext'
import { getCommandFromInput, isCommandTool } from '../../components/agent/panel/toolPartUtils'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { isBotRow } from '../../lib/agentAvatarChoices'
import { useOpenedConversation } from '../../lib/openedConversation'
import { openBotEditor } from '../bot-settings/openBotEditor'

import type { ToolPart } from '../../components/agent/panel/parts'

export function RefusedChannelLine({ part }: { part: ToolPart }) {
  const command = isCommandTool(part) && getCommandFromInput(part.input)
  const opened = useOpenedConversation(useContext(CardConversationContext)?.sessionId ?? '')

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-[10px] bg-surface-sunken px-3 py-2.5 text-[13px] text-main">
      <Lock aria-hidden className="size-3.5 shrink-0 text-secondary" />
      <p dir="auto" className="min-w-0 flex-1 basis-60 break-words">
        {part.errorText}
        {command && (
          <code dir="ltr" className="mt-1 line-clamp-3 block text-[12px] text-secondary">
            {command}
          </code>
        )}
      </p>
      {opened?.isOwner && isBotRow(opened) && (
        <Button
          size="sm"
          variant="secondary"
          onClick={(event) => openBotEditor(opened.sessionId, 'connections', event.currentTarget)}
        >
          {t('Change access')}
        </Button>
      )}
    </div>
  )
}
