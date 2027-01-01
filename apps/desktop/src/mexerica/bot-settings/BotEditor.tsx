import { Tabs } from '@base-ui/react/tabs'
import { Loader2 } from 'lucide-react'
import { useCallback, useId, useState } from 'react'

import { BotTriggers, AdvancedPage, GeneralPage } from '../../components/agent/EditBotPages'
import { AppAlertDialog } from '../../components/ui/alert-dialog'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { BotRoleField } from '../channels/BotRoleField'
import { InstructionCompareOffer } from '../instruction-compare/CompareOffer'
import { useLeaveGuard } from '../settings-link/leaveGuard'

import { BotCommandsSection } from './BotCommandsSection'
import { BotMemorySection } from './BotMemorySection'
import { botSkillsAndCopy } from './editorOptions'
import { BOT_TABS } from './route'
import { SectionFold } from './section-fold'
import { TeammatesMcpField } from './TeammatesMcpField'
import { useBotDraft } from './useBotDraft'

import type { AgentConversation } from '../../api/agent-types'
import type { BotTab } from './route'
import type { BotDraft } from './useBotDraft'
import type { ReactNode } from 'react'

const LABELS: Record<BotTab, () => string> = {
  general: () => t('General'),
  connections: () => t('Connections'),
  instructions: () => t('Instructions'),
  skills: () => t('Skills'),
  automations: () => t('Automations'),
  tools: () => t('Tools'),
}

const tabClass =
  '-mb-px flex min-h-10 shrink-0 items-center whitespace-nowrap border-b-2 border-transparent px-0.5 text-[13px] ' +
  'font-medium text-secondary outline-none hover:text-main aria-selected:border-action-primary ' +
  'aria-selected:text-main focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-line-focus'

/** The fields one Save covers; Enter in a one-line field saves too. */
function DraftForm({ draft, children }: { draft: BotDraft; children: ReactNode }) {
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        void draft.save()
      }}
    >
      <fieldset disabled={draft.saving} className="m-0 min-w-0 space-y-5 border-0 p-0">
        {children}
        {/* With two text fields, the browser sends the form on Enter only when it has this. */}
        <button type="submit" hidden />
      </fieldset>
    </form>
  )
}

/** Its owner's one place to change a Bot, whichever way it was opened. */
export function BotEditor({
  teamId,
  bot,
  title,
  instructions,
  rows,
  runtimeId,
  initialTab = 'general',
  sections,
}: {
  teamId: string
  bot: string
  title: string
  /** As saved; the caller waits for it, so an unread text is never saved over. */
  instructions: string
  rows?: readonly AgentConversation[]
  runtimeId: string | undefined
  initialTab?: BotTab
  /** The settings that apply at once, for each tab. */
  sections: (tab: BotTab, openTab: (tab: BotTab) => void) => ReactNode
}) {
  const draft = useBotDraft(teamId, bot, title, instructions)
  const { dirty } = draft
  const expanded = botSkillsAndCopy.use()
  const tabs = expanded ? BOT_TABS : BOT_TABS.filter((id) => id !== 'skills')

  const first = !expanded && initialTab === 'skills' ? 'connections' : initialTab
  const [tab, setTab] = useState<BotTab>(first)
  // A tab opened once stays mounted: a note being written survives a look at another tab.
  const [seen, setSeen] = useState<ReadonlySet<BotTab>>(() => new Set([first]))
  const [leaving, setLeaving] = useState<{ proceed: () => void } | null>(null)
  const ask = useCallback((proceed: () => void) => setLeaving({ proceed }), [setLeaving])

  useLeaveGuard(dirty, ask)

  const ids = useId()
  const show = (next: BotTab) => {
    setTab(next)
    setSeen((held) => new Set([...held, next]))
  }
  // What asked for the tab hides with its own, so the focus goes on to the tab.
  const openTab = (next: BotTab) => {
    show(next)
    document.getElementById(`${ids}-${next}`)?.focus()
  }

  const content: Record<BotTab, ReactNode> = {
    general: (
      <DraftForm draft={draft}>
        <GeneralPage
          name={draft.name}
          onNameChange={(name) => draft.edit({ name })}
          avatar={draft.avatar}
          defaultArt={draft.defaultArt}
          onAvatarChange={(avatar) => draft.edit({ avatar })}
          background={draft.background}
          onBackgroundChange={(background) => draft.edit({ background })}
          photo={draft.photo}
          isPublic={draft.isPublic}
          onPublicChange={(isPublic) => draft.edit({ isPublic })}
          role={
            draft.role !== undefined && (
              <BotRoleField value={draft.role} onChange={(role) => draft.edit({ role })} />
            )
          }
        />
        {draft.teammatesMcp !== undefined && (
          <TeammatesMcpField
            checked={draft.teammatesMcp}
            onChange={(teammatesMcp) => draft.edit({ teammatesMcp })}
          />
        )}
      </DraftForm>
    ),
    connections: null,
    skills: null,
    instructions: (
      <>
        <DraftForm draft={draft}>
          <AdvancedPage
            teamId={teamId}
            sessionId={bot}
            name={title}
            instructions={draft.instructions}
            rows={expanded ? rows : undefined}
            onInstructionsChange={(next) => draft.edit({ instructions: next })}
            unsaved={draft.instructions !== instructions}
            onInstructionsRestored={(text) => void draft.restored(text)}
          />
        </DraftForm>
        <InstructionCompareOffer
          teamId={teamId}
          sessionId={bot}
          name={draft.name}
          saved={draft.instructionSaves > 0 && !draft.instructionsDirty}
          saves={draft.instructionSaves}
          onRestored={(text) => void draft.restored(text)}
        />
        <SectionFold value="open">
          <BotMemorySection teamId={teamId} bot={bot} />
        </SectionFold>
      </>
    ),
    automations: (
      <>
        <BotTriggers teamId={teamId} sessionId={bot} name={title} />
        <SectionFold value="open">
          <BotCommandsSection teamId={teamId} bot={bot} runtimeId={runtimeId} />
        </SectionFold>
      </>
    ),
    tools: null,
  }

  return (
    <>
      <Tabs.Root value={tab} onValueChange={show}>
        <Tabs.List
          aria-label={t('Edit Bot')}
          className="flex flex-wrap gap-x-5 border-b border-line-control"
        >
          {tabs.map((id) => (
            <Tabs.Tab key={id} id={`${ids}-${id}`} value={id} className={tabClass}>
              {LABELS[id]()}
            </Tabs.Tab>
          ))}
        </Tabs.List>
        {tabs.map((id) => (
          <Tabs.Panel
            key={id}
            value={id}
            keepMounted={seen.has(id)}
            className="pt-5 outline-none focus-visible:ring-1 focus-visible:ring-line-focus"
          >
            <div className="peer flex flex-col gap-4">
              {content[id]}
              {sections(id, openTab)}
            </div>
            {/* An older server or a missing component can leave a tab with no section at all. */}
            <p className="hidden text-[13px] text-tertiary peer-empty:block">
              {t('Nothing here yet')}
            </p>
          </Tabs.Panel>
        ))}
      </Tabs.Root>
      {dirty && (
        <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-end gap-2 border-t border-line-control/60 bg-main py-3">
          <span role="status" className="me-auto text-[12.5px] text-secondary">
            {t('Unsaved changes')}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={draft.saving}
            onClick={draft.discard}
          >
            {t('Cancel')}
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={draft.saving || !draft.name.trim()}
            onClick={() => void draft.save()}
          >
            {draft.saving && <Loader2 aria-hidden className="size-3.5 animate-spin" />}
            {t('Save')}
          </Button>
        </div>
      )}
      <AppAlertDialog
        open={leaving !== null}
        destructive
        title={t('Discard changes?')}
        description={t('Your changes to {name} are not saved yet.', { name: title })}
        confirmLabel={t('Discard')}
        cancelLabel={t('Keep editing')}
        onConfirm={() => {
          draft.discard()
          leaving?.proceed()
        }}
        onClose={() => setLeaving(null)}
      />
    </>
  )
}
