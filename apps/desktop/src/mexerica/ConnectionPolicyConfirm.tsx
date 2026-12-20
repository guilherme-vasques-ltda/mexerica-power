import { ConfirmDialog } from '../components/ConfirmDialog'
import { Checkbox } from '../components/ui/checkbox'
import { t } from '../i18n'

import { CONNECTION_EFFECTS } from './connection-policy-contract'
import { effectLabel } from './connection-policy-labels'

import type { ConnectionEffect, ConnectionPolicyEntry } from './connection-policy-contract'

/** A change that waits for the owner: every action, no access for many, or chosen actions. */
export type PendingChoice = {
  level: 'all' | 'none' | 'custom'
  entries: ConnectionPolicyEntry[]
  /** The connections custom actions fit; the others are all or nothing and stay as they are. */
  fitting: ConnectionPolicyEntry[]
  name: string
  /** The Bot the change is for, when the page shows several. */
  bot?: string
}

function allText(pending: PendingChoice) {
  const one = pending.entries.length === 1
  const count = pending.entries.length

  return {
    title: pending.bot
      ? one
        ? t('Allow {bot} to do everything on {name}?', { bot: pending.bot, name: pending.name })
        : t('Allow {bot} to do everything on {count} connections?', { bot: pending.bot, count })
      : one
        ? t('Allow this Bot to do everything on {name}?', { name: pending.name })
        : t('Allow this Bot to do everything on {count} connections?', { count }),
    description: one
      ? t('The Bot can do everything this account allows, including actions added later.')
      : t('The Bot can do everything these accounts allow, including actions added later.'),
    confirm: t('Allow all actions'),
  }
}

const lowerFirst = (text: string) => text.charAt(0).toLocaleLowerCase() + text.slice(1)

/** What each action does on this kind of account, shown under its box when the account says. */
export type EffectHints = Partial<Record<ConnectionEffect, string>>

function customTitle(pending: PendingChoice) {
  const one = pending.fitting.length === 1
  const count = pending.fitting.length

  if (pending.bot) {
    return one
      ? t('What {bot} may do on {name}', {
          bot: pending.bot,
          name: pending.fitting[0]?.name ?? pending.name,
        })
      : t('What {bot} may do on {count} connections', { bot: pending.bot, count })
  }

  return one
    ? t('What this Bot may do on {name}', { name: pending.fitting[0]?.name ?? pending.name })
    : t('What this Bot may do on {count} connections', { count })
}

function CustomEffects({
  pending,
  effects,
  onEffects,
  hints,
}: {
  pending: PendingChoice
  effects: ConnectionEffect[]
  onEffects: (effects: ConnectionEffect[]) => void
  hints?: EffectHints
}) {
  const skipped = pending.entries.length - pending.fitting.length

  return (
    <span className="mt-3 block space-y-2">
      <span className={hints ? 'block space-y-1.5' : 'flex flex-wrap gap-x-3 gap-y-1'}>
        {CONNECTION_EFFECTS.map((effect) => (
          <label key={effect} className="flex items-start gap-1.5 text-main">
            <Checkbox
              checked={effects.includes(effect)}
              onCheckedChange={(checked) =>
                onEffects(
                  checked ? [...effects, effect] : effects.filter((each) => each !== effect),
                )
              }
            />
            <span>
              {effectLabel(effect)}
              {hints?.[effect] && (
                <span className="block text-[12px] text-tertiary">{hints[effect]}</span>
              )}
            </span>
          </label>
        ))}
      </span>
      {skipped > 0 && (
        <span className="block">
          {t('All-or-nothing connections left as they are: {count}', { count: skipped })}
        </span>
      )}
    </span>
  )
}

/** The confirmation a change across many connections, or to every action, waits for. */
export function ConnectionPolicyConfirm({
  pending,
  effects,
  onEffects,
  onConfirm,
  onClose,
  hints,
}: {
  pending: PendingChoice | null
  effects: ConnectionEffect[]
  onEffects: (effects: ConnectionEffect[]) => void
  onConfirm: () => void
  onClose: () => void
  hints?: EffectHints
}) {
  let text = { title: '', description: '' as React.ReactNode, confirm: '' }

  if (pending?.level === 'all') {
    const all = allText(pending)

    text = hints
      ? {
          ...all,
          description: (
            <span className="block space-y-2">
              <span className="block">{all.description}</span>
              <span className="block space-y-1">
                {CONNECTION_EFFECTS.filter((effect) => hints[effect]).map((effect) => (
                  <span key={effect} className="block">
                    <span className="text-main">{effectLabel(effect)}</span>:{' '}
                    {lowerFirst(hints[effect] ?? '')}
                  </span>
                ))}
              </span>
            </span>
          ),
        }
      : all
  } else if (pending?.level === 'none') {
    text = {
      title: t('Remove access from {count} connections?', { count: pending.entries.length }),
      description: t('This Bot stops using these connections.'),
      confirm: t('Remove access'),
    }
  } else if (pending) {
    text = {
      title: customTitle(pending),
      description: (
        <CustomEffects pending={pending} effects={effects} onEffects={onEffects} hints={hints} />
      ),
      confirm: t('Save'),
    }
  }

  return (
    <ConfirmDialog
      open={pending !== null}
      title={text.title}
      description={text.description}
      confirmLabel={text.confirm}
      destructive={pending?.level === 'none'}
      {...(pending?.level !== 'none' && { icon: null })}
      onConfirm={onConfirm}
      onClose={onClose}
    />
  )
}
