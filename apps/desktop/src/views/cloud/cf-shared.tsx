import { useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import type { CommonProps } from './shared'

export type CfViewProps = CommonProps & { teamId: string; accountId: string }

/**
 * Drill-down selection for a Cloudflare list view, lifted to tab state so the
 * GLOBAL breadcrumb owns the section + leaf chrome (App.tsx). Detail views must
 * NOT render their own section breadcrumb — that produces a double breadcrumb.
 * `name` is the leaf label; `id` is the stable API id when it differs (D1/KV);
 * `prefix` is the R2 object-browser path.
 */
export type CfDetailRef = { name: string; id?: string; prefix?: string }
export type CfDrillProps = {
  detail: CfDetailRef | null
  setDetail: (d: CfDetailRef | null) => void
}

/**
 * Slim right-aligned action bar for a Cloudflare detail view. The detail view's
 * section + leaf live in the GLOBAL breadcrumb (App.tsx), so detail views never
 * render their own breadcrumb — this only carries per-detail actions / status.
 */
export function CfDetailActionBar({ children }: { children?: React.ReactNode }) {
  if (!children) return null

  return (
    <div className="flex items-center justify-end gap-2 px-4 py-2 border-b border-line-control bg-surface-canvas text-[12.5px]">
      {children}
    </div>
  )
}

export function CfMetaRow({
  label,
  value,
  mono,
}: {
  label: string
  value: React.ReactNode
  mono?: boolean
}) {
  return (
    <div className="flex items-start gap-3 py-1">
      <span className="w-40 shrink-0 text-[12px] text-tertiary">{label}</span>
      <span className={`text-[12.5px] text-secondary break-all ${mono ? 'font-mono' : ''}`}>
        {value}
      </span>
    </div>
  )
}

export function DialogFooter({
  saving,
  onCancel,
  onSave,
  label,
  savingLabel = t('Saving…'),
}: {
  saving: boolean
  onCancel: () => void
  onSave: () => void
  label: string
  savingLabel?: string
}) {
  return (
    <div className="flex items-center justify-end gap-2 px-5 py-3 border-t border-line-control">
      <button
        type="button"
        onClick={onCancel}
        disabled={saving}
        className="px-3 py-1.5 rounded-md text-secondary hover:text-main text-[12.5px] disabled:opacity-50"
      >
        {t('Cancel')}
      </button>
      <Button size="sm" type="button" onClick={onSave} disabled={saving}>
        {saving ? savingLabel : label}
      </Button>
    </div>
  )
}

export function CreateNameDialog({
  title,
  label,
  placeholder,
  initial,
  confirmLabel,
  onClose,
  onCreate,
}: {
  title: string
  label: string
  placeholder?: string
  initial?: string
  confirmLabel?: string
  onClose: () => void
  onCreate: (name: string) => Promise<void>
}) {
  const [name, setName] = useState(initial ?? '')
  const [saving, setSaving] = useState(false)

  async function create() {
    if (!name.trim()) {
      toast.error(t('{label} is required.', { label }))

      return
    }
    setSaving(true)
    try {
      await onCreate(name.trim())
    } catch (e) {
      toast.apiError(t('Something went wrong'), e, {
        fallback: t('Check your connection and try again.'),
      })
      setSaving(false)
    }
  }

  return (
    <Modal open onClose={onClose} title={title} width={440}>
      <div className="px-5 py-4 space-y-2 text-[13px]">
        <label className="block">
          <div className="text-[12px] text-secondary mb-1">{label}</div>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={placeholder}
            autoFocus
            className="w-full px-2.5 py-1.5 rounded-md bg-surface border border-line-control text-main outline-none focus:border-line-focus font-mono text-[12.5px]"
          />
        </label>
      </div>
      <DialogFooter
        saving={saving}
        onCancel={onClose}
        onSave={() => void create()}
        label={confirmLabel ?? t('Create')}
      />
    </Modal>
  )
}
