import { ChevronRight } from 'lucide-react'

import { t } from '../../../i18n'
import { BOTS_SECTION } from '../../settings/catalog'
import { requestSettingsSection } from '../../settings-link/openSettings'
import { SettingsCard } from '../SettingsCard'

/** Where each Bot's own voice is chosen: in its settings, one Bot at a time. */
export function BotVoicesRow({
  onOpen,
  buttonRef,
}: {
  onOpen?: () => void
  buttonRef?: (card: HTMLButtonElement | null) => void
}) {
  return (
    <SettingsCard>
      <button
        type="button"
        ref={buttonRef}
        onClick={onOpen ?? (() => requestSettingsSection(BOTS_SECTION))}
        className="flex w-full items-center justify-between gap-4 rounded-xl px-4 py-3 text-left outline-none hover:bg-state-hover focus-visible:ring-1 focus-visible:ring-line-focus"
      >
        <span className="min-w-0">
          <span className="block text-[13px] text-main">{t("Bots' voices")}</span>
          <span className="mt-0.5 block text-[12px] text-tertiary">
            {t('Give a Bot a voice of its own, or turn its voice off, in its settings.')}
          </span>
        </span>
        <ChevronRight aria-hidden className="size-4 shrink-0 text-tertiary" />
      </button>
    </SettingsCard>
  )
}
