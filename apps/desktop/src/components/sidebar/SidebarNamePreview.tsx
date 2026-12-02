// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import {
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  PanelLeft,
  Plus,
  Search,
  SquarePen,
} from 'lucide-react'

import { t } from '../../i18n'
import { MexeriquinhaImage } from '../../mexerica/MexeriquinhaImage'
import { mexeriquinhaArt } from '../../mexerica/mexeriquinhas'
import { AppRail } from '../../mexerica/shell/AppRail'
import { TeamBarIcon } from '../../mexerica/TeamIconPicker'
import { Kbd } from '../ui/kbd'

import { SidebarTeamSwitcher } from './header'
import { SidebarSectionHeading } from './SidebarSectionHeading'
import './sidebar-pages.css'

import type { UserInfo } from '../../types'

// The bots a team starts with are not there yet, so their names stay blank. Their faces are
// Mexeriquinhas of the defaults a new Bot may get, by role id.
const BOTS: [string, string][] = [
  ['pincelima', '56%'],
  ['codaba', '40%'],
  ['pomita', '48%'],
]

const noop = () => {}

/**
 * A quiet, non-interactive piece of the Nuphos window for the "name your team"
 * screens, built from the real sidebar parts: the team switcher row carries
 * the name as it is typed, so people see where the name will live before they
 * commit to it. It runs off the right of its column like the app peeking in.
 */
export function SidebarNamePreview({ name, user }: { name: string; user: UserInfo }) {
  const label = name.trim() || t('Team')

  return (
    <div
      inert
      aria-hidden
      className="flex h-[540px] w-[680px] flex-shrink-0 select-none flex-col rounded-l-xl border-y border-l border-line-control/60 bg-surface-canvas"
    >
      {/* The top bar, as the window draws it: the team switcher with the team's
        discreet icon carries the name as it is typed, then the list toggle and
        history. Search lives in the list card, not here. */}
      <div className="flex h-11 flex-shrink-0 items-center gap-2 px-4">
        {['#ff5f57', '#febc2e', '#28c840'].map((color) => (
          <span key={color} className="h-3 w-3 rounded-full" style={{ background: color }} />
        ))}
        <div className="ml-3 min-w-0">
          <SidebarTeamSwitcher
            compact
            loading={false}
            teamSegment={{ label, icon: <TeamBarIcon name={label} /> }}
          />
        </div>
        <PanelLeft className="h-4 w-4 flex-shrink-0 text-tertiary" strokeWidth={1.8} />
        <ChevronLeft className="h-4 w-4 flex-shrink-0 text-tertiary" strokeWidth={1.8} />
        <ChevronRight className="h-4 w-4 flex-shrink-0 text-tertiary" strokeWidth={1.8} />
      </div>
      <div className="h-0.5 flex-shrink-0 bg-line-brand" />
      <div className="flex min-h-0 flex-1">
        <AppRail
          tabs={{ page: 0, onPage: noop, counts: [0, 0, 0] }}
          connectors={{ open: false, onOpen: noop }}
          user={user}
          onLogout={noop}
        />
        {/* The list card, with the search field at its top (a picture of
          ListSearchField, not the control: this preview does nothing). */}
        <div className="list-card my-[var(--sheet-inset)] flex w-[196px] flex-shrink-0 flex-col pt-2">
          <div className="px-2.5 pb-1.5">
            <div className="flex h-8 w-full items-center gap-2 rounded-lg border border-line-control bg-surface-sheet px-2.5 text-[13px] text-tertiary">
              <Search className="h-[15px] w-[15px] flex-shrink-0" strokeWidth={1.5} />
              <span className="min-w-0 flex-1 truncate">{t('Search')}</span>
              <Kbd combo="mod+k" />
            </div>
          </div>
          <div className="flex items-center px-2.5 pb-1">
            <SidebarSectionHeading
              section={{ title: 'Channels', items: [], nonCollapsible: true }}
              collapsed={false}
              toggle={noop}
            />
            <Plus className="mr-2 h-3.5 w-3.5 text-tertiary" strokeWidth={2} />
          </div>
          <div className="flex-1 space-y-0.5 px-2.5">
            {BOTS.map(([role, width]) => (
              <div key={role} className="flex h-9 items-center gap-2.5 px-2">
                <MexeriquinhaImage
                  art={mexeriquinhaArt(role, role)}
                  state="livre"
                  size={24}
                  className="size-6 flex-shrink-0 object-contain"
                />
                <div className="h-2 rounded-full bg-state-selected" style={{ width }} />
              </div>
            ))}
          </div>
        </div>
        {/* An empty chat: its title, then the composer waiting at the bottom. */}
        <div className="workspace-content-surface flex min-w-0 flex-1 flex-col">
          <div className="flex h-11 items-center gap-2 px-4 text-[13px] text-secondary">
            <SquarePen className="h-4 w-4 text-tertiary" strokeWidth={1.8} />
            {t('New chat')}
          </div>
          <div className="flex-1" />
          <div className="m-4 flex h-20 items-start justify-between rounded-2xl border border-line-control/70 p-4">
            <div className="mt-1 h-2 w-28 rounded-full bg-state-selected" />
            <span className="flex h-7 w-7 items-center justify-center self-end rounded-lg bg-state-selected text-tertiary">
              <ArrowUp className="h-4 w-4" strokeWidth={2.4} />
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}
