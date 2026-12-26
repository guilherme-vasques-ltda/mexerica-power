// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Link2, X } from 'lucide-react'
import { useEffect, useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { fieldClass } from '../../components/ui/input-group'
import { AppSelect } from '../../components/ui/select'
import { locale, t } from '../../i18n'

import { useWorkspaceRowLink } from '../../lib/workspaceRowLink'
import { DRIVE_BROWSER } from './contract'
import { changeGrant } from './EditorDraft'
import { PublicLinks } from './PublicLinks'

import type { DriveChoices } from './contract'
import type { Session } from './EditorSession'

type Props = { session: Session; choices: DriveChoices; close: () => void }

export function Comments({ session, choices, close, selection }: Props & { selection: string }) {
  const { head, editable, ready, pending, update } = session
  const [text, setText] = useState('')
  const [quote, setQuote] = useState(selection)
  const validQuote = quote.length <= 4000 && head.content.includes(quote)
  const allowed = editable && ready && validQuote && Boolean(text.trim())

  async function submit() {
    if (!allowed) return
    if (await update({ action: 'comment', text: text.trim(), ...(quote ? { quote } : {}) })) {
      setText('')
      setQuote('')
    }
  }

  return (
    <Modal
      open
      onClose={pending === 'comment' ? undefined : close}
      title={t('Comments')}
      width={480}
    >
      <div className="space-y-4 p-4 text-[13px] text-main">
        {editable && (
          <form
            className="space-y-2"
            onSubmit={(event) => {
              event.preventDefault()
              void submit()
            }}
          >
            {quote && (
              <div className="flex items-start gap-2">
                <blockquote className="line-clamp-4 flex-1 border-l-2 border-line-control pl-3 whitespace-pre-wrap break-words text-secondary">
                  {quote}
                </blockquote>
                <IconButton
                  label={t('Remove excerpt')}
                  icon={<X />}
                  type="button"
                  onClick={() => setQuote('')}
                />
              </div>
            )}
            {!validQuote && (
              <p className="text-warning">
                {t(
                  'Select up to 4,000 characters that match the saved Markdown or remove the excerpt.',
                )}
              </p>
            )}
            <textarea
              className={`${fieldClass} min-h-20 resize-y py-2`}
              value={text}
              disabled={pending === 'comment'}
              maxLength={2000}
              aria-label={t('Add a comment')}
              placeholder={t('Add a comment')}
              onChange={(event) => setText(event.target.value)}
            />
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-tertiary">
                {ready ? `${String(text.length)} / 2000` : t('Save your changes first.')}
              </span>
              <Button type="submit" size="sm" disabled={!allowed}>
                {t('Post comment')}
              </Button>
            </div>
          </form>
        )}
        {!head.comments.length && <p className="text-secondary">{t('No comments yet')}</p>}
        {head.comments.map((comment) => (
          <article
            key={comment.id}
            className="selectable space-y-2 border-t border-line-control pt-3 break-words"
          >
            <header className="text-xs text-tertiary">
              <strong className="text-main">
                {choices.users.find((user) => user.id === comment.author)?.name ?? comment.author}
              </strong>
              {' · '}v{comment.version} · {new Date(comment.createdAt).toLocaleString(locale)}
            </header>
            {comment.quote && (
              <blockquote className="border-l-2 border-line-control pl-3 whitespace-pre-wrap text-secondary">
                {comment.quote}
              </blockquote>
            )}
            <p className="whitespace-pre-wrap">{comment.text}</p>
          </article>
        ))}
      </div>
    </Modal>
  )
}

export function Sharing({ session, teamId, choices, close }: Props & { teamId: string }) {
  const { head, ready, pending, update } = session
  const { linkForRow, copyLink } = useWorkspaceRowLink()
  const href = linkForRow({ active: 'team.drive', filter: DRIVE_BROWSER + head.id })
  const [grants, setGrants] = useState(head.grants)
  const [filter, setFilter] = useState('')
  const [version] = useState(head.version)
  const [sequence] = useState(head.sequence)
  const [conflict] = useState(session.manageConflict)
  const stale =
    version !== head.version || sequence !== head.sequence || conflict !== session.manageConflict

  useEffect(() => {
    if (stale) close()
  }, [stale, close])
  const matching = filter.trim().toLocaleLowerCase(locale)
  const byKind = {
    user: choices.users.filter((user) => user.id !== head.ownerId),
    bot: choices.bots,
  }
  const save = async () => {
    if (
      ready &&
      !stale &&
      sequence !== undefined &&
      (await update({ action: 'share', grants, expectedSequence: sequence }))
    )
      close()
  }

  return (
    <Modal
      open
      title={t('Share document')}
      width={470}
      onClose={pending ? undefined : close}
      footer={
        <div className="flex items-center justify-between gap-2 p-4">
          <span className="text-xs text-secondary">{grants.length} / 50</span>
          <Button
            size="sm"
            disabled={!ready || stale || sequence === undefined || grants.length > 50}
            onClick={() => void save()}
          >
            {t('Save access')}
          </Button>
        </div>
      }
    >
      <div className="space-y-3 p-4 text-[13px] text-main">
        <p className="text-secondary">
          {t('Editors can change this document and add comments. Readers can view it.')}
        </p>
        {href && (
          <div className="flex items-center gap-3">
            <Button variant="secondary" size="sm" onClick={() => void copyLink(href)}>
              <Link2 className="size-4" />
              {t('Copy link')}
            </Button>
            <span className="text-xs text-tertiary">
              {t('Only people who already have access can open this link.')}
            </span>
          </div>
        )}
        <input
          className={`${fieldClass} h-8`}
          type="search"
          aria-label={t('Search people and Bots')}
          placeholder={t('Search people and Bots')}
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
        />
        {(['user', 'bot'] as const).map((kind) => {
          const options = byKind[kind]
          const missing = grants.filter(
            (grant) => grant.kind === kind && !options.some((item) => item.id === grant.id),
          )
          const matches = [...options, ...missing.map(({ id }) => ({ id, name: id }))].filter(
            (item) => item.name.toLocaleLowerCase(locale).includes(matching),
          )

          return (
            <section key={kind}>
              <h3 className="mb-1 text-xs font-medium text-secondary">
                {kind === 'user' ? t('People') : t('Bots')}
              </h3>
              {!matches.length && <p className="py-2 text-xs text-tertiary">{t('No results')}</p>}
              {matches.map(({ id, name }) => {
                const grant = grants.find((g) => g.kind === kind && g.id === id)
                const unknown = missing.some((g) => g.id === id)

                return (
                  <div key={id} className="flex items-center justify-between gap-2 py-1">
                    <span className="truncate" title={name}>
                      {name}
                    </span>
                    <AppSelect
                      size="sm"
                      className="w-36 shrink-0"
                      ariaLabel={t('Access for {name}', { name })}
                      value={grant?.role ?? 'none'}
                      disabled={Boolean(pending) || (!grant && grants.length >= 50)}
                      options={[
                        { value: 'none', label: t('No access') },
                        { value: 'reader', label: t('Reader'), disabled: unknown },
                        { value: 'editor', label: t('Editor'), disabled: unknown },
                      ]}
                      onValueChange={(role) => setGrants(changeGrant(grants, { id, kind }, role))}
                    />
                  </div>
                )
              })}
            </section>
          )
        })}
        {!head.archived && (
          <PublicLinks
            teamId={teamId}
            userId={head.ownerId}
            item={{ type: 'document', target: { scope: 'personal' }, doc: head }}
          />
        )}
      </div>
    </Modal>
  )
}
