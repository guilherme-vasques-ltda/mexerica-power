// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { locale, t } from '../../i18n'

import { ReviewPreview, ScreenContent } from './ScreenContent'
import { useReview } from './useReview'

import type { ReviewProps } from './useReview'

const when = (date: string) => new Date(date).toLocaleString(locale)

export function ReviewDialog(props: ReviewProps) {
  const { design, page, frame, task, close } = props
  const state = useReview(props)
  const {
    version,
    busy,
    mode,
    setMode,
    taskReady,
    stale,
    startTask,
    text,
    setText,
    criteria,
    setCriteria,
    author,
    review,
    approved,
    step,
    mapId,
    map,
    diagram,
    changed,
    node,
    current,
    writable,
    save,
    send,
    fresh,
  } = state
  const blocked = mode === 'task' ? !taskReady : stale

  return (
    <Modal
      open
      onClose={busy ? undefined : close}
      width={850}
      title={t('Review screen')}
      description={`${design.name} / ${page.name} / ${frame.title}`}
    >
      <div className="space-y-4 p-1 text-[13px] text-main">
        {fresh.error && <p>{t('Failed to open design')}</p>}
        {blocked && (
          <p role="status">{t('This version changed. Reopen the screen to review it.')}</p>
        )}
        {mode === 'edit' ? (
          <ScreenContent
            busy={busy}
            readOnly={!writable || stale}
            frame={frame}
            page={page}
            save={(next) => void save(next)}
            cancel={() => setMode('read')}
          />
        ) : (fresh.error || stale) && mode !== 'task' ? null : (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <ReviewPreview
                frame={frame}
                label={t('Current version')}
                destinations={page.objects.filter((o) => o.type === 'frame')}
                paths={page.links
                  .filter((l) => l.source === frame.id)
                  .map((l) => {
                    const to = page.objects.find((o) => o.id === l.target)

                    return {
                      target: l.target,
                      label: l.label ?? '',
                      title: to?.type === 'frame' ? to.title : l.target,
                    }
                  })}
              />
              {approved && !current ? (
                <ReviewPreview
                  frame={approved.frame}
                  label={t('Approved version')}
                  paths={approved.paths}
                  destinations={approved.destinations}
                />
              ) : (
                <div className="space-y-3 self-center rounded-xl bg-surface-sunken p-4">
                  <strong className="block text-base">
                    {current ? t('Approved version') : t('Review screen')}
                  </strong>
                  <p>{t('Approval records this screen for the team. Nothing goes live.')}</p>
                  <p className="text-secondary">{when(version)}</p>
                </div>
              )}
            </div>
            {approved && (
              <p role="status" className="break-words">
                {t('Approved version')} · {when(approved.version)} · {author(approved.author)} ·{' '}
                {when(approved.at)}
              </p>
            )}
            {step && (
              <div className="space-y-2 rounded-lg border border-main p-3">
                <p>
                  {t('Step')} · {diagram?.name} / {step.label} · {step.owner || t('Unassigned')}
                </p>
                {map.isPending
                  ? t('Loading…')
                  : changed && (
                      <>
                        <strong className="block text-warning">
                          {t('Step changed. Review this screen.')}
                        </strong>
                        {node && (
                          <p>
                            {node.label} · {node.owner || t('Unassigned')}
                          </p>
                        )}
                        {diagram?.views
                          .find((v) => v.id === step.viewId)
                          ?.edges.filter((e) => e.source === step.nodeId)
                          .map((e) => (
                            <p key={e.id}>
                              {e.label || t('Next')} →{' '}
                              {diagram.nodes.find((n) => n.id === e.target)?.label}
                            </p>
                          ))}
                        {writable && !stale && diagram && node && (
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={busy}
                            onClick={() =>
                              void send({
                                kind: 'link',
                                mapId,
                                viewId: step.viewId,
                                nodeId: step.nodeId,
                                mapVersion: diagram.updatedAt,
                              })
                            }
                          >
                            {t('Update link')}
                          </Button>
                        )}
                      </>
                    )}
                {writable && !stale && (
                  <Button
                    size="sm"
                    disabled={busy}
                    variant="ghost"
                    onClick={() => void send({ kind: 'unlink' })}
                  >
                    {t('Unlink')}
                  </Button>
                )}
              </div>
            )}
            <section className="space-y-2">
              <h3 className="font-semibold">{t('Comments')}</h3>
              {review?.comments.map((c, i) => (
                <div key={i} className="break-words rounded-lg bg-surface-sunken p-2">
                  <p className="text-xs text-secondary">
                    {author(c.author)} · {when(c.at)} ·{' '}
                    {c.version === version ? t('Current version') : when(c.version)}
                  </p>
                  <p className="whitespace-pre-wrap">{c.text}</p>
                </div>
              ))}
              {writable && mode === 'read' && (
                <div className="flex items-center gap-2">
                  <input
                    aria-label={t('Comment')}
                    placeholder={t('What needs to change?')}
                    value={text}
                    disabled={busy}
                    onChange={(e) => setText(e.target.value)}
                    maxLength={1000}
                    className={`${fieldClass} h-9 min-w-0`}
                  />
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busy || !text.trim()}
                    onClick={() => void send({ kind: 'comment', text })}
                  >
                    {t('Comment')}
                  </Button>
                </div>
              )}
            </section>
            {mode === 'task' && (
              <label className="block">
                {t('What should work when this is ready?')}
                <textarea
                  aria-label={t('Request')}
                  className={`${fieldClass} mt-2 py-2`}
                  rows={3}
                  value={criteria}
                  disabled={busy}
                  maxLength={2000}
                  onChange={(e) => setCriteria(e.target.value)}
                />
                <span className="text-secondary">
                  {t('The task includes the approved version, links and these instructions.')}
                </span>
              </label>
            )}
            {writable && (
              <div className="flex flex-wrap justify-end gap-2">
                {mode === 'task' ? (
                  <>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={busy}
                      onClick={() => setMode('read')}
                    >
                      {t('Cancel')}
                    </Button>
                    <Button
                      size="sm"
                      disabled={busy || !taskReady || !criteria.trim()}
                      onClick={() => void send({ kind: 'check' })}
                    >
                      {t('New task')}
                    </Button>
                  </>
                ) : (
                  <>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={busy}
                      onClick={() => setMode('edit')}
                    >
                      {t('Edit text and buttons')}
                    </Button>
                    {current ? (
                      task && (
                        <Button size="sm" disabled={busy} onClick={startTask}>
                          {t('Request implementation')}
                        </Button>
                      )
                    ) : (
                      <Button
                        size="sm"
                        disabled={busy || changed || Boolean(text.trim())}
                        onClick={() => void send({ kind: 'approve' })}
                      >
                        {t('Approve this version')}
                      </Button>
                    )}
                  </>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  )
}
