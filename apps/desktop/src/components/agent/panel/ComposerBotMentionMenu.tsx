import { BellRing, Quote } from 'lucide-react'

import { t } from '../../../i18n'
import { Menu, MenuContent, MenuGroup, MenuGroupLabel, MenuItem } from '../../ui/menu'

import { botChipOf } from './composerBotMentions'

import type { BotMentionMode } from '../../../api/mention-types'

/**
 * The menu a channel Bot's chip opens in the composer (MEP-792): whether that one `@Name`
 * wakes the Bot or only cites it. One menu for the whole composer, anchored to the chip.
 */
export function ComposerBotMentionMenu({
  chip,
  onPick,
  onClose,
}: {
  chip: HTMLElement | null
  onPick: (chip: HTMLElement, mode: BotMentionMode) => void
  onClose: (restoreCaret: boolean) => void
}) {
  const current = botChipOf(chip)?.mode

  return (
    <Menu
      open={Boolean(chip && current)}
      modal={false}
      onOpenChange={(open, details) => {
        if (!open) onClose(details.reason === 'escape-key')
      }}
    >
      {chip && current && (
        <MenuContent anchor={chip} side="top" finalFocus={false}>
          <MenuGroup>
            <MenuGroupLabel>{t('Mention mode')}</MenuGroupLabel>
            <MenuItem
              icon={<BellRing size={14} />}
              selected={current === 'wake'}
              onClick={() => onPick(chip, 'wake')}
            >
              {t('Wake Bot')}
            </MenuItem>
            <MenuItem
              icon={<Quote size={14} />}
              selected={current === 'reference'}
              onClick={() => onPick(chip, 'reference')}
            >
              {t('Reference only')}
            </MenuItem>
          </MenuGroup>
        </MenuContent>
      )}
    </Menu>
  )
}
