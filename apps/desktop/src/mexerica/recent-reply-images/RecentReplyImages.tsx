import { X } from 'lucide-react'
import { useMemo, useState } from 'react'

import { IconButton } from '../../components/ui/icon-button'
import { t } from '../../i18n'

import { pickImages, replyPostIds } from './images'
import { recentReplyImages } from './preference'
import { useDisplayedImages } from './useDisplayedImages'

import type { AgentActiveRun, AgentPersistedMessage } from '../../api'
import type { RefObject } from 'react'

/** For one active turn of the visible conversation. Its key resets it across turns and tabs. */
export function RecentReplyImages({
  scrollRoot,
  messages,
  agent,
  since,
  onDismiss,
}: {
  scrollRoot: RefObject<HTMLElement | null>
  messages: readonly AgentPersistedMessage[]
  agent: string
  since: number
  onDismiss: () => void
}) {
  const posts = useMemo(() => replyPostIds(messages, agent, since), [agent, messages, since])
  const images = useDisplayedImages(scrollRoot, posts)
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(() => new Set())
  const [failed, setFailed] = useState<ReadonlyMap<string, string>>(() => new Map())
  const shown = pickImages(
    images.filter((image) => failed.get(image.key) !== image.source),
    dismissed,
  )

  if (shown.length === 0) return null

  return (
    <section
      aria-label={t('Recent images')}
      className="flex w-fit max-w-full items-center gap-2 rounded-lg border border-line-control bg-surface-raised px-2 py-1.5"
    >
      <span className="truncate text-[12px] text-secondary">{t('Recent images')}</span>
      {shown.map(({ key, label, source, trigger, expiresAt }) => (
        <button
          key={key}
          type="button"
          aria-label={t('Preview {name}', { name: label || t('Image') })}
          title={label}
          className="size-9 shrink-0 cursor-zoom-in overflow-hidden rounded-md border border-line-control focus-visible:outline-2 focus-visible:outline-line-focus"
          onClick={() => {
            if (Date.now() < expiresAt && scrollRoot.current?.contains(trigger)) trigger.click()
          }}
        >
          <img
            src={source}
            alt=""
            draggable={false}
            className="size-full object-cover"
            onError={() => setFailed((previous) => new Map(previous).set(key, source))}
          />
        </button>
      ))}
      <IconButton
        label={t('Hide recent images')}
        size="sm"
        icon={<X aria-hidden="true" />}
        onClick={() => {
          setDismissed(new Set([...dismissed, ...images.map((image) => image.key)]))
          onDismiss()
        }}
      />
    </section>
  )
}

/** Only mount the strip when the visible conversation's own running Agent has an identified turn. */
export function RecentReplyImagesSlot({
  scope,
  run,
  ...view
}: Omit<Parameters<typeof RecentReplyImages>[0], 'since'> & {
  scope: string
  run: AgentActiveRun | null | undefined
}) {
  const enabled = recentReplyImages.use()
  const at = run?.startedAt?.trim()
  const since = at && /^\d+$/u.test(at) ? Number(at) : Date.parse(at ?? '')

  if (!enabled || !run?.streamId || !Number.isFinite(since) || since <= 0) return null

  return <RecentReplyImages key={JSON.stringify([scope, run.streamId])} {...view} since={since} />
}
