import { KeyRound } from 'lucide-react'
import { useRef } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { useTerminalKey } from './useTerminalKey'

import type { TerminalKeyAgent } from '../../../shared/mexerica/terminal-key'

const NAMES: Record<TerminalKeyAgent, string> = {
  'claude-code': 'Claude Code',
  codex: 'Codex',
  pi: 'Pi',
}

/** Asked once on this computer: closing it is a no, and Computer settings changes either answer. */
export function TerminalKeyQuestion({ active }: { active: boolean }) {
  const { state, choose } = useTerminalKey()
  const answered = useRef(false)
  const found = state?.found ?? []

  const refuse = () => {
    if (answered.current) return
    answered.current = true
    choose(false).catch((err: unknown) => {
      answered.current = false
      toast.apiError(t('Could not save the terminal key setting'), err)
    })
  }

  return (
    <ConfirmDialog
      open={active && found.length > 0 && !state?.choice}
      icon={<KeyRound className="h-4 w-4" strokeWidth={2} />}
      title={t('Use the AI key from your terminal?')}
      description={
        <div className="space-y-2">
          <p>
            {t(
              'The terminal on this computer already has an AI key for {agents} ({hosts}). Your Bots can use it when you send a message or one of your automations runs.',
              {
                agents: found.map(({ agent }) => NAMES[agent]).join(', '),
                hosts: [...new Set(found.flatMap(({ hosts }) => hosts))].join(', '),
              },
            )}
          </p>
          <p>
            {t(
              "The cost goes to your account with that AI. The key stays on this computer and is not used for your teammates' messages.",
            )}
          </p>
        </div>
      }
      confirmLabel={t('Use my key')}
      cancelLabel={t("Don't use")}
      onConfirm={async () => {
        await choose(true)
        answered.current = true
      }}
      onClose={refuse}
    />
  )
}
