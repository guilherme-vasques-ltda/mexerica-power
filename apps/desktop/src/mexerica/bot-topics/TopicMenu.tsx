import { Popover } from '@base-ui/react/popover'
import clsx from 'clsx'
import { Archive, Check, ChevronDown, MessagesSquare, Pencil, Pin, X } from 'lucide-react'
import { useState } from 'react'

import { api } from '../../api'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { announceChatTitle } from '../../lib/chatTitleEvents'

import { normalize } from './topicTabs'

import type { TopicTab } from './topicTabs'

export function RenameTopic({
  teamId,
  tab,
  close,
}: {
  teamId: string
  tab: TopicTab
  close: () => void
}) {
  const [name, setName] = useState(tab.name)
  const [saving, setSaving] = useState(false)
  const reserved = normalize(name) === normalize(t('Main|topic tab'))
  const invalid = !name.trim() || reserved

  async function save() {
    if (invalid || saving || !tab.id) return
    setSaving(true)
    try {
      const result = await api.agentRenameConversation(tab.id, name.trim(), teamId)

      announceChatTitle({ sessionId: tab.id, teamId, title: result.title })
      close()
    } catch (error) {
      toast.apiError(t('Could not rename the chat'), error, {
        fallback: t('Check your connection and try again.'),
      })
      setSaving(false)
    }
  }

  return (
    <Modal open title={t('Rename the chat')} appearance="prompt" width={420} onClose={close}>
      <form
        className="space-y-4 px-5 pb-5"
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <input
          autoFocus
          aria-label={t('Name')}
          aria-invalid={invalid}
          maxLength={120}
          value={name}
          disabled={saving}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && e.nativeEvent.isComposing) e.preventDefault()
          }}
          className="w-full rounded-md border border-line-control bg-main px-3 py-2 text-[13px] outline-none focus:border-line-focus"
        />
        {reserved && (
          <p role="status" className="text-[13px] text-secondary">
            {t('This name is reserved. Choose another name.')}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" disabled={saving} onClick={close}>
            {t('Cancel')}
          </Button>
          <Button type="submit" variant="primary" disabled={invalid || saving}>
            {saving ? t('Saving…') : t('Save')}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

const row =
  'flex min-h-9 w-full cursor-pointer items-center gap-2 rounded-lg px-2 text-start hover:bg-state-hover focus-visible:outline-line-focus'

export function TopicMenu({
  tabs,
  active,
  select,
  rename,
  archive,
}: {
  tabs: TopicTab[]
  active: TopicTab
  select: (tab: TopicTab) => void
  rename: (tab: TopicTab) => void
  archive: (tab: TopicTab) => void
}) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const query = tabs.length >= 6 ? normalize(search) : ''
  const isHidden = (tab: TopicTab) => tab.archived && !tab.pending && tab !== active
  const matches = tabs.filter((tab) =>
    query === normalize(t('Main|topic tab')) ? !tab.id : normalize(tab.name).includes(query),
  )

  function choose(tab: TopicTab) {
    setOpen(false)
    select(tab)
  }

  return (
    <Popover.Root
      open={open}
      onOpenChange={(value) => {
        setOpen(value)
        setSearch('')
      }}
    >
      <Popover.Trigger className="flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg px-1 text-secondary hover:bg-state-hover focus-visible:outline-line-focus">
        <span className="max-w-28 truncate @max-[520px]:sr-only">{t('Topics')}</span>
        <b className="min-w-5 rounded-md bg-surface-muted px-1 text-[12px] font-semibold text-primary">
          {tabs.filter((tab) => !isHidden(tab)).length}
        </b>
        {tabs.some((tab) => tab.pending) && (
          <span
            role="img"
            aria-label={t('Needs your decision')}
            className="size-2 shrink-0 rounded-full bg-status-attention"
          />
        )}
        <ChevronDown size={13} aria-hidden />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="bottom" align="end" sideOffset={6} className="z-floating">
          <Popover.Popup
            aria-label={t('Topics')}
            className="flex max-h-[min(70vh,var(--available-height))] w-[302px] max-w-[90vw] flex-col rounded-xl border border-line-control bg-surface-raised p-1.5 text-[13px] text-primary shadow-[shadow:var(--surface-shadow)] outline-none"
          >
            <div className="flex items-center justify-between px-2 py-1 font-semibold">
              {t('Conversations with this Bot')}
              <IconButton
                size="sm"
                label={t('Close')}
                icon={<X />}
                onClick={() => setOpen(false)}
              />
            </div>
            {tabs.length >= 6 && (
              <input
                autoFocus
                type="search"
                aria-label={t('Search')}
                placeholder={t('Search')}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing && matches.length === 1) {
                    e.preventDefault()
                    choose(matches[0])
                  }
                }}
                className="m-1 rounded-lg border border-line-control px-2 py-2 focus:outline-line-focus"
              />
            )}
            <div className="min-h-0 overflow-y-auto">
              {!matches.length && <p className="p-2 text-secondary">{t('No results')}</p>}
              {[false, true].map((hidden) => {
                const group = matches.filter((tab) => isHidden(tab) === hidden)

                return (
                  group.length > 0 && (
                    <section key={String(hidden)}>
                      {hidden && (
                        <h3 className="px-2 pt-2 text-[12px] text-secondary">
                          {t('Archived|personalTasks')} · {t('This device')}
                        </h3>
                      )}
                      {group.map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          aria-current={active === tab ? 'page' : undefined}
                          className={clsx(row, active === tab && 'bg-state-hover font-semibold')}
                          onClick={() => choose(tab)}
                        >
                          {tab.id ? (
                            <MessagesSquare className="size-3.5 shrink-0" aria-hidden />
                          ) : (
                            <Pin size={14} aria-hidden />
                          )}
                          <bdi className="min-w-0 flex-1 [overflow-wrap:anywhere]">{tab.name}</bdi>
                          {tab.pending && (
                            <span className="text-[12px] font-medium text-status-attention">
                              {t('Needs your decision')}
                            </span>
                          )}
                          {tab.archived
                            ? t('Reopen')
                            : active === tab && (
                                <Check size={14} className="text-link" aria-hidden />
                              )}
                        </button>
                      ))}
                    </section>
                  )
                )
              })}
              {active.id && !query && (
                <div className="mt-1 border-t border-line-control pt-1">
                  <button
                    type="button"
                    className={row}
                    onClick={() => {
                      setOpen(false)
                      rename(active)
                    }}
                  >
                    <Pencil size={14} />
                    {t('Rename')}
                  </button>
                  {!active.archived && (
                    <button
                      type="button"
                      className={row}
                      onClick={() => {
                        setOpen(false)
                        archive(active)
                      }}
                    >
                      <Archive size={14} />
                      {t('Archive')} · {t('This device')}
                    </button>
                  )}
                </div>
              )}
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}
