import { ChevronRight } from 'lucide-react'

import { AgentProviderIcon } from '../../components/agent/panel/icons'
import { selectedAgentName } from '../../components/agent/panel/runtimeControlSignOut'
import { t } from '../../i18n'

import type { RuntimeControl } from '../../components/agent/panel/RuntimeSelector'

/** What the model picker needs to offer the runtime first: the chat's own, and how to change it. */
export type ChatEngine = { control: RuntimeControl; onOpen: () => void }

/** The model picker's first row: the runtime the chat answers on, opening the runtime list. */
export function ChatEngineRow({ engine, onLeave }: { engine: ChatEngine; onLeave: () => void }) {
  const { control } = engine
  const name = selectedAgentName(control)

  return (
    <button
      type="button"
      aria-label={t('Switch runtime')}
      title={name}
      onClick={() => {
        onLeave()
        engine.onOpen()
      }}
      className="flex w-full shrink-0 items-center gap-2 border-b border-line-control/60 px-3 py-2 text-start text-[13px] hover:bg-state-hover focus-visible:bg-state-hover focus-visible:outline-none"
    >
      <AgentProviderIcon
        provider={control.value?.provider}
        runtimeId={control.value?.id}
        className="size-3.5 shrink-0"
      />
      <span className="shrink-0 text-main">{t('Where it runs')}</span>
      <span className="min-w-0 flex-1 truncate text-end text-secondary">{name}</span>
      <ChevronRight aria-hidden className="size-3.5 shrink-0 text-tertiary rtl:rotate-180" />
    </button>
  )
}
