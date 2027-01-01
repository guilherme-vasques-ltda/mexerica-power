// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { AlarmClock } from 'lucide-react'
import { useRef, useState } from 'react'

import { t } from '../../i18n'
import { botAvatarBackgroundColor } from '../../lib/botAvatarBackgrounds'
import { CopyInstructions } from '../../mexerica/bot-settings/CopyInstructions'
import { InstructionReview } from '../../mexerica/instruction-review/InstructionReview'
import { InstructionVersions } from '../../mexerica/instruction-versions/InstructionVersions'
import { MexeriquinhaImage } from '../../mexerica/MexeriquinhaImage'
import { MexeriquinhaPicker } from '../../mexerica/MexeriquinhaPicker'
import { mexeriquinhaArt } from '../../mexerica/mexeriquinhas'
import { Field } from '../../views/settings/shared'
import { inputClasses } from '../../views/settings/styles'

import { AvatarBackgroundPicker } from './AvatarBackgroundPicker'
import { RuntimeSelector } from './panel/RuntimeSelector'
import { PublicBotField } from './PublicBotField'
import { TriggerRow } from './summary/TriggerRow'
import { useTriggers } from './summary/useTriggers'

import type { AgentConversation } from '../../api/agent-types'
import type { RuntimeControl } from './panel/RuntimeSelector'
import type { BotAvatarBackground } from '../../lib/botAvatarBackgrounds'
import type { ReactNode } from 'react'

/** A Field for a group of controls: a label element would hand its clicks to the first one. */
function Group({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={label}>
      <span className="mb-1.5 block text-[12.5px] font-medium text-secondary">{label}</span>
      {children}
      {hint && <span className="mt-1.5 block text-[12px] text-tertiary">{hint}</span>}
    </div>
  )
}

/**
 * The Bot's name and face. A Bot wearing a photo has no character picked, so no tint either; one
 * with a legacy or unknown name has no role picked and wears `defaultArt`, and may take a tint.
 */
export function GeneralPage({
  name,
  onNameChange,
  avatar,
  defaultArt,
  onAvatarChange,
  background,
  onBackgroundChange,
  photo,
  isPublic,
  onPublicChange,
  runtime,
  role,
}: {
  /** The field for what the Bot does, under its name. */
  role?: ReactNode
  name: string
  onNameChange: (name: string) => void
  /** The picked role id, or `base`. */
  avatar?: string
  /** The art a Bot with no role picked wears; absent for a photo. */
  defaultArt?: string
  onAvatarChange: (avatar: string) => void
  background: BotAvatarBackground
  onBackgroundChange: (background: BotAvatarBackground) => void
  photo?: string
  /** Whether teammates may add the Bot to their chats; unknown until the directory is read. */
  isPublic?: boolean
  onPublicChange?: (isPublic: boolean) => void
  /** The owner's control of where the Bot runs; its pick moves the Bot at once, not with Save. */
  runtime?: RuntimeControl
}) {
  const [preview, setPreview] = useState<string | null>(null)
  const shown = preview ?? (avatar ? mexeriquinhaArt('', avatar) : defaultArt)
  // Only a picked tint draws a disc behind the character.
  const tint = background === 'none' ? undefined : botAvatarBackgroundColor(background)

  return (
    <>
      <div className="flex items-end gap-4">
        {shown ? (
          <span className="relative size-14 shrink-0">
            {tint && (
              <span className="absolute inset-0 rounded-full" style={{ background: tint }} />
            )}
            <MexeriquinhaImage
              art={shown}
              state="livre"
              blinkOnHover
              size={56}
              className="relative size-14 object-contain"
            />
          </span>
        ) : (
          <img src={photo} alt="" className="size-14 shrink-0 rounded-full object-cover" />
        )}
        <div className="min-w-0 flex-1">
          <Field label={t('Name|person')}>
            <input
              maxLength={120}
              value={name}
              onChange={(event) => onNameChange(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && event.nativeEvent.isComposing) event.preventDefault()
              }}
              className={inputClasses}
            />
          </Field>
        </div>
      </div>
      {role}
      <Group label={t('Character')}>
        {!avatar && defaultArt && (
          <span className="mb-1.5 block text-[12px] text-tertiary">
            {t('No role picked yet. This is its default face.')}
          </span>
        )}
        <MexeriquinhaPicker
          value={avatar}
          onPick={onAvatarChange}
          onPreview={setPreview}
          // The name field takes focus first.
          autoFocus={false}
          // Short enough that Background shows without scrolling in a 900px-tall window.
          listClassName="max-h-[min(232px,30vh)]"
        />
      </Group>
      {(Boolean(avatar) || Boolean(defaultArt)) && (
        <Group label={t('Background')}>
          <AvatarBackgroundPicker value={background} onChange={onBackgroundChange} start />
        </Group>
      )}
      {runtime?.onSelect && (
        <Group
          label={t('Runtime')}
          hint={t('Where this Bot works. Moving it takes effect right away, without Save.')}
        >
          <RuntimeSelector {...runtime} asField />
        </Group>
      )}
      {onPublicChange && isPublic !== undefined && (
        <PublicBotField checked={isPublic} onChange={onPublicChange} />
      )}
    </>
  )
}

/** The Bot's Triggers, each switch applied at once. */
export function BotTriggers({
  teamId,
  sessionId,
  name,
}: {
  teamId: string
  sessionId: string
  name: string
}) {
  const { triggers, loaded, isPending, pending, toggle } = useTriggers(teamId, sessionId)
  const [openId, setOpenId] = useState<string | null>(null)

  return (
    <Group
      label={t('Automations')}
      hint={t('Switches apply right away. Open an automation to edit it.')}
    >
      {isPending && <p className="text-xs text-tertiary">{t('Loading…')}</p>}
      {loaded && triggers.length === 0 && (
        <div className="flex flex-col items-center gap-1 rounded-xl border border-dashed border-line-control px-4 py-6 text-center">
          <AlarmClock aria-hidden strokeWidth={1.75} className="mb-1 size-4 text-tertiary" />
          <p className="text-[13px] font-medium text-main">{t('No automations yet')}</p>
          <p className="text-xs text-tertiary">
            {t('Ask {name} in chat to schedule recurring work.', { name })}
          </p>
        </div>
      )}
      {triggers.length > 0 && (
        <div className="divide-y divide-line-control rounded-xl border border-line-control">
          {triggers.map((trigger) => (
            <div key={trigger.id} className="px-3 py-1">
              <TriggerRow
                trigger={trigger}
                teamId={teamId}
                open={openId === trigger.id}
                busy={pending.includes(trigger.id)}
                onToggleOpen={() => setOpenId((open) => (open === trigger.id ? null : trigger.id))}
                onToggle={(enabled) => toggle(trigger, enabled)}
              />
            </div>
          ))}
        </div>
      )}
    </Group>
  )
}

/** The Bot's instructions, saved with the rest. */
export function AdvancedPage({
  teamId,
  sessionId,
  name,
  instructions,
  rows,
  onInstructionsChange,
  unsaved,
  onInstructionsRestored,
}: {
  teamId: string
  sessionId: string
  name: string
  instructions: string
  rows?: readonly AgentConversation[]
  onInstructionsChange: (instructions: string) => void
  /** Whether `instructions` still differs from what is saved. */
  unsaved: boolean
  onInstructionsRestored: (instructions: string) => void
}) {
  const field = useRef<HTMLTextAreaElement>(null)

  return (
    <>
      {rows && (
        <CopyInstructions
          teamId={teamId}
          bot={sessionId}
          rows={rows}
          draft={instructions}
          unsaved={unsaved}
          onCopy={(text) => {
            onInstructionsChange(text)
            field.current?.focus()
          }}
        />
      )}
      <Field
        label={t('Bot instructions|chat settings')}
        hint={t('Markdown. {name} follows these from its next turn.', { name })}
      >
        <textarea
          ref={field}
          value={instructions}
          placeholder={t('Tell this Bot how to work…')}
          onChange={(event) => onInstructionsChange(event.target.value)}
          className={`${inputClasses} block h-[180px] resize-y py-2 text-[13px] leading-5`}
        />
      </Field>
      <InstructionVersions
        teamId={teamId}
        sessionId={sessionId}
        unsaved={unsaved}
        onRestored={onInstructionsRestored}
      />
      <InstructionReview
        teamId={teamId}
        sessionId={sessionId}
        text={instructions}
        onChange={onInstructionsChange}
        field={field}
      />
    </>
  )
}
