import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { locale, t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { Field } from '../../views/settings/shared'
import { inputClasses } from '../../views/settings/styles'

import type { ResponseStyle, ResponseStylePatch } from '../../../shared/mexerica/response-style'

export function ResponseStyleCard({
  teamId,
  style,
  canEdit,
  onSaved,
}: {
  teamId: string
  style: ResponseStyle
  canEdit: boolean
  onSaved: () => void
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const value = draft ?? style.text
  const changed = draft !== null && draft !== style.text
  const mutation = useMutation(
    {
      mutationFn: (patch: ResponseStylePatch) =>
        window.api.mexericaSaveResponseStyle(teamId, patch),
      onSuccess: () => {
        setDraft(null)
        toast.success(t('Response style saved'))
        onSaved()
      },
      onError: (err) => toast.apiError(t('Couldn’t save the response style'), err),
    },
    queryClient,
  )
  const saving = mutation.isPending

  return (
    <section className="mb-8 rounded-xl border border-line-control p-4">
      <div className="mb-3 flex items-start justify-between gap-4">
        <div>
          <h2 className="text-[15px] font-semibold text-main">{t('Response style')}</h2>
          <p className="mt-0.5 text-[12.5px] text-tertiary">
            {t(
              'The base tone for every reply in this team. Team and personal instructions win over it.',
            )}
          </p>
        </div>
        <span
          role="status"
          className="shrink-0 rounded-full bg-surface-sunken px-2 py-0.5 text-[11.5px] text-secondary"
        >
          {style.isDefault ? t('Using the default') : t('Edited')}
        </span>
      </div>
      <Field label={t('Response style')}>
        <textarea
          value={value}
          readOnly={!canEdit}
          maxLength={style.maxChars}
          rows={6}
          onChange={(event) => setDraft(event.target.value)}
          className={`${inputClasses} h-auto resize-y py-2 text-[12.5px]`}
        />
      </Field>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <span className="text-[11.5px] text-tertiary">
          {value.length.toLocaleString(locale)} / {style.maxChars.toLocaleString(locale)}
        </span>
        {canEdit && (
          <div className="ms-auto flex gap-2">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={saving || (style.isDefault && !changed)}
              onClick={() => mutation.mutate({ reset: true })}
            >
              {t('Restore default')}
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={saving || !changed}
              onClick={() => mutation.mutate({ text: value })}
            >
              {saving ? t('Saving…') : t('Save')}
            </Button>
          </div>
        )}
      </div>
      {!canEdit && (
        <p className="mt-2 text-[12px] text-tertiary">
          {t('Only administrators and editors can change them.')}
        </p>
      )}
    </section>
  )
}
