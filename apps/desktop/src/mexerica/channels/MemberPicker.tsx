import { Loader2, Search } from 'lucide-react'
import { useId, useState } from 'react'

import { PersonFace } from '../../components/agent/PersonFace'
import { useTeamDirectory } from '../../components/agent/useTeamDirectory'
import { Button } from '../../components/ui/button'
import { Checkbox } from '../../components/ui/checkbox'
import { InputGroup, InputGroupInput } from '../../components/ui/input-group'
import { t } from '../../i18n'
import { GuestNotice } from '../guest-bot/GuestNotice'

import type { Pickable } from '../../components/agent/PersonFace'

const fold = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()

/** Agents and people to put in a channel, under one search field, each with what they do. */
export function MemberPicker({
  teamId,
  label,
  members,
  retryMembers,
  invitable,
  picked,
  disabled,
  onToggle,
}: {
  teamId: string
  label: { text: string; hidden?: boolean }
  members: Pickable[] | null
  retryMembers?: () => void
  invitable: Pickable[]
  picked: Pickable[]
  disabled: boolean
  onToggle: (member: Pickable) => void
}) {
  const id = useId()
  const [query, setQuery] = useState('')
  const roles = new Map(
    useTeamDirectory(teamId)?.flatMap((member) =>
      member.bots.map((bot) => [bot.sessionId, bot.role] as const),
    ),
  )
  const wanted = fold(query.trim())
  const matching = invitable.filter((member) =>
    [member.name, member.email, roles.get(member.id) ?? ''].some((text) =>
      fold(text).includes(wanted),
    ),
  )
  const groups = [
    { title: t('Bots'), rows: matching.filter((member) => member.agent) },
    { title: t('People'), rows: matching.filter((member) => !member.agent) },
  ].filter(({ rows }) => rows.length > 0)

  return (
    <div className="flex min-h-0 flex-col gap-1.5">
      <label
        htmlFor={id}
        className={label.hidden ? 'sr-only' : 'text-[13px] font-medium text-main'}
      >
        {label.text}
      </label>
      <InputGroup className="flex h-9 items-center gap-2 rounded-lg border border-line-control px-2.5">
        <Search aria-hidden className="size-4 shrink-0 text-tertiary" />
        <InputGroupInput
          id={id}
          value={query}
          disabled={disabled}
          placeholder={t('Search Agents and people')}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
            // Enter picks the one match; it never sends the form around the field.
            event.preventDefault()
            if (wanted && matching.length === 1) onToggle(matching[0])
          }}
          className="text-[13px] text-main placeholder:text-tertiary"
        />
      </InputGroup>
      {retryMembers && (
        <div
          role="status"
          className="flex items-center justify-between gap-2 text-[12px] text-secondary"
        >
          {t('Failed to load team members')}
          <Button type="button" variant="secondary" size="sm" onClick={retryMembers}>
            {t('Retry')}
          </Button>
        </div>
      )}
      {!members && !retryMembers && (
        <div className="flex items-center gap-2 py-1 text-[12px] text-tertiary">
          <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" />
          {t('Loading members…')}
        </div>
      )}
      {/* As tall as the list without a search, so typing never moves what is below. */}
      <div
        className="-mx-2 max-h-[232px] overflow-y-auto scrollbar-thin"
        style={{ minHeight: Math.min(232, invitable.length * 44 + 56) }}
      >
        {groups.map(({ title, rows }) => (
          <div key={title} role="group" aria-label={title}>
            <div aria-hidden className="px-2 pb-0.5 pt-1.5 text-[12px] font-medium text-tertiary">
              {title}
            </div>
            {rows.map((member) => {
              const role = roles.get(member.id)

              return (
                <label
                  key={member.id}
                  className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1 hover:bg-state-hover"
                >
                  <PersonFace person={member} size={32} className="!rounded-full" />
                  <span className="min-w-0 flex-1 leading-snug">
                    <span className="block truncate text-[13px] font-medium text-main" dir="auto">
                      {member.name || member.email}
                    </span>
                    {role && (
                      <span className="block truncate text-[12px] text-secondary" dir="auto">
                        {role}
                      </span>
                    )}
                  </span>
                  <Checkbox
                    checked={picked.some(({ id: each }) => each === member.id)}
                    disabled={disabled}
                    onCheckedChange={() => onToggle(member)}
                  />
                </label>
              )
            })}
          </div>
        ))}
        {members && groups.length === 0 && (
          <p role="status" className="px-2 py-1.5 text-[13px] text-secondary">
            {wanted ? t('No one with that name.') : t('Everyone is already in the channel.')}
          </p>
        )}
      </div>
      {picked.some((member) => member.agent && !member.guest) && (
        <p aria-live="polite" className="text-[12px] leading-snug text-secondary">
          {t(
            'Adding your Bot lets everyone here talk to it. Anything that needs approval still waits for you in its own chat.',
          )}
        </p>
      )}
      {picked.some((member) => member.guest) && <GuestNotice />}
    </div>
  )
}


