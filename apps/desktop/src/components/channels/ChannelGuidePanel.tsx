import { useId } from 'react'

import { t } from '../../i18n'
import { unsavedChanges } from '../../lib/unsavedChanges'
import { Button } from '../ui/button'

import { useChannelGuide } from './useChannelGuide'

export function ChannelGuidePanel(props: Parameters<typeof useChannelGuide>[0]) {
  const editor = useChannelGuide(props)
  const label = useId()
  const leave = (proceed: () => void) =>
    unsavedChanges.leave(proceed, (entry) => entry.id === props.id)
  const { latest, draft, saving, conflict } = editor

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-6 py-6">
      <section className="mx-auto max-w-[42rem] space-y-4">
        <h2 className="text-base font-semibold text-main">{t('Channel guide')}</h2>
        {editor.loading && (
          <p role="status" className="text-sm text-secondary">
            {t('Loading…')}
          </p>
        )}
        {editor.loadError && (
          <div className="flex flex-wrap items-center gap-2 text-sm text-secondary" role="status">
            <span>{t('Could not load the channel guide.')}</span>
            <Button size="sm" variant="secondary" onClick={editor.reload}>
              {t('Try again')}
            </Button>
          </div>
        )}
        {latest &&
          (draft === null ? (
            <>
              {latest.guide ? (
                <div className="select-text whitespace-pre-wrap break-words text-sm text-main">
                  {latest.guide}
                </div>
              ) : (
                <p className="text-sm text-secondary">
                  {latest.canEdit
                    ? t(
                        'Add shared background for everyone in this channel. Bots receive this guide when they wake.',
                      )
                    : t("This channel doesn't have a guide yet.")}
                </p>
              )}
              {latest.canEdit && (
                <Button size="sm" onClick={editor.begin}>
                  {t('Edit guide')}
                </Button>
              )}
            </>
          ) : (
            <form
              className="space-y-3"
              onSubmit={(event) => {
                event.preventDefault()
                if (editor.canSave) void editor.save()
              }}
              onKeyDown={(event) => {
                if (
                  event.key === 'Escape' ||
                  ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's')
                ) {
                  event.preventDefault()
                  event.stopPropagation()
                  if (event.key === 'Escape') leave(editor.discard)
                  else if (editor.canSave) void editor.save()
                }
              }}
            >
              <label htmlFor={label} className="block text-sm font-medium text-main">
                {t('Guide text')}
              </label>
              <textarea
                id={label}
                value={draft}
                maxLength={latest.maxLength}
                onChange={(event) => editor.setDraft(event.target.value)}
                readOnly={saving || !latest.canEdit}
                aria-describedby={`${label}-count`}
                className="min-h-52 w-full resize-y rounded-lg border border-line-control bg-surface-sunken px-3 py-2 text-sm text-main focus-visible:outline focus-visible:outline-2 focus-visible:outline-line-focus"
                autoFocus
              />
              <p id={`${label}-count`} className="text-xs tabular-nums text-secondary">
                {t('{count} / {max} characters', { count: draft.length, max: latest.maxLength })}
              </p>
              {draft.trim().length === 0 && latest.guide && (
                <p className="text-xs text-secondary">{t('Saving an empty guide clears it.')}</p>
              )}
              {editor.saveError && (
                <p role="alert" className="text-sm text-error">
                  {t('Could not save the channel guide.')}
                </p>
              )}
              {conflict && (
                <div
                  role="alert"
                  className="space-y-2 rounded-lg border border-line-control p-3 text-sm text-secondary"
                >
                  <p>{t('The channel guide has changed.')}</p>
                  <p className="whitespace-pre-wrap break-words text-main">
                    {latest.guide || t("This channel doesn't have a guide yet.")}
                  </p>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      leave(() => {
                        editor.discard()
                        editor.reload()
                      })
                    }
                  >
                    {t('Reload latest version')}
                  </Button>
                </div>
              )}
              {!latest.canEdit && (
                <p role="status" className="text-sm text-secondary">
                  {t('The channel guide is read-only.')}
                </p>
              )}
              <div className="flex gap-2">
                <Button type="submit" size="sm" disabled={!editor.canSave}>
                  {saving ? t('Saving…') : t('Save guide')}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={saving}
                  onClick={() => leave(editor.discard)}
                >
                  {t('Cancel')}
                </Button>
              </div>
            </form>
          ))}
      </section>
    </div>
  )
}
