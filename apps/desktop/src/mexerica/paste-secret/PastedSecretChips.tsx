// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Popover } from '@base-ui/react/popover'
import clsx from 'clsx'
import { ChevronDown, Eye, EyeOff, KeyRound, Trash2, TriangleAlert } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { t } from '../../i18n'

import { hasComputer } from '../computer/here'
import { VaultInApp } from '../computer/VaultInApp'
import { findDuplicateSecrets, isValidSecretName, maskSecretValue } from './detectPastedSecrets'

import type { PastedSecretItem, SecretDuplicateKind } from './detectPastedSecrets'

export type PastedSecretChipsProps = {
  readonly items: readonly PastedSecretItem[]
  readonly vaultNames: ReadonlySet<string>
  readonly busy: boolean
  readonly onRename: (id: number, name: string) => void
  readonly onRemove: (id: number) => void
  readonly onPastePlain: (id: number) => void
  readonly onSaveAll: () => void
  readonly onDiscardAll: () => void
}

export function PastedSecretChips(props: PastedSecretChipsProps) {
  const { items, vaultNames, busy, onSaveAll, onDiscardAll } = props

  if (items.length === 0) return null
  const duplicates = findDuplicateSecrets(items, vaultNames)
  const hasInvalid = items.some((item) => !isValidSecretName(item.name))
  const hasDuplicate = duplicates.size > 0
  const saveDisabled = busy || hasInvalid || hasDuplicate
  const saveLabel = busy
    ? t('Saving…')
    : items.length === 1
      ? t('Save to Vault')
      : t('Save all to Vault ({count})', { count: items.length })

  return (
    <div
      className="mb-2 flex flex-wrap items-center gap-1.5"
      role="region"
      aria-label={t('Detected keys')}
    >
      {items.map((item) => {
        const duplicate = duplicates.get(item.id) ?? null
        const invalid = !isValidSecretName(item.name)
        const warned = duplicate !== null || invalid
        const Icon = warned ? TriangleAlert : KeyRound

        return (
          <Popover.Root key={item.id}>
            <Popover.Trigger
              disabled={busy}
              render={
                <Button
                  type="button"
                  size="xs"
                  variant="secondary"
                  className={clsx(
                    'max-w-[min(55vw,15rem)] gap-1 font-mono',
                    warned && 'border-warning text-warning',
                  )}
                />
              }
            >
              <Icon
                aria-hidden
                className={clsx('size-3 shrink-0', warned ? 'text-warning' : 'text-tertiary')}
              />
              <span className="truncate">{item.name}</span>
              <ChevronDown aria-hidden className="size-3 shrink-0 text-tertiary" />
            </Popover.Trigger>
            <Popover.Portal>
              <Popover.Positioner
                side="top"
                align="start"
                sideOffset={6}
                collisionPadding={12}
                className="z-floating"
              >
                <Popover.Popup
                  aria-label={item.name}
                  className="w-72 max-w-[calc(100vw-24px)] rounded-xl border border-line-control bg-surface-raised p-3 shadow-[shadow:var(--surface-shadow-raised)] outline-none"
                >
                  <SecretChipDetails
                    item={item}
                    duplicate={duplicate}
                    busy={busy}
                    onRename={props.onRename}
                    onRemove={props.onRemove}
                    onPastePlain={props.onPastePlain}
                  />
                </Popover.Popup>
              </Popover.Positioner>
            </Popover.Portal>
          </Popover.Root>
        )
      })}
      <div className="ml-auto flex items-center gap-1">
        <Button type="button" size="xs" variant="ghost" disabled={busy} onClick={onDiscardAll}>
          {t('Discard')}
        </Button>
        {hasComputer() && (
          <Button
            type="button"
            size="xs"
            variant="primary"
            disabled={saveDisabled}
            onClick={onSaveAll}
          >
            {saveLabel}
          </Button>
        )}
      </div>
    </div>
  )
}

function SecretChipDetails({
  item,
  duplicate,
  busy,
  onRename,
  onRemove,
  onPastePlain,
}: {
  item: PastedSecretItem
  duplicate: SecretDuplicateKind | null
  busy: boolean
  onRename: (id: number, name: string) => void
  onRemove: (id: number) => void
  onPastePlain: (id: number) => void
}) {
  const [revealed, setRevealed] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [draftName, setDraftName] = useState(item.name)
  const validDraft = isValidSecretName(draftName)
  const changed = draftName !== item.name

  if (confirming) {
    return (
      <div className="space-y-2 text-[12px] text-secondary">
        <p>{t('The full value will appear in your draft and be sent if you submit it.')}</p>
        <div className="flex justify-end gap-1.5">
          <Button type="button" variant="ghost" size="xs" onClick={() => setConfirming(false)}>
            {t('Cancel')}
          </Button>
          <Button
            type="button"
            variant="destructive"
            size="xs"
            disabled={busy}
            onClick={() => onPastePlain(item.id)}
          >
            {t('Paste as text')}
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-2.5 text-[12px]">
      <div className="space-y-1">
        <div className="flex items-center gap-1">
          <input
            value={draftName}
            disabled={busy}
            spellCheck={false}
            autoComplete="off"
            aria-label={t('Key name')}
            onChange={(event) => setDraftName(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                event.stopPropagation()
                if (changed && validDraft) onRename(item.id, draftName)
              }
            }}
            className="min-w-0 flex-1 rounded-md border border-line-control bg-surface px-2 py-1 font-mono text-[12px] text-primary outline-none focus:border-line-focus"
          />
          {changed && (
            <Button
              type="button"
              size="xs"
              variant="secondary"
              disabled={!validDraft || busy}
              onClick={() => onRename(item.id, draftName)}
            >
              {t('Rename')}
            </Button>
          )}
        </div>
        {!validDraft && (
          <p className="text-[11px] text-error">
            {t('Use letters, numbers, and underscores, starting with a letter.')}
          </p>
        )}
      </div>

      <div className="flex items-center justify-between gap-2 rounded-md bg-surface-muted px-2 py-1">
        <code className="min-w-0 break-all font-mono text-[12px] text-primary">
          {revealed ? item.value : maskSecretValue(item.value)}
        </code>
        <IconButton
          type="button"
          size="sm"
          label={
            revealed ? t('Hide {name}', { name: item.name }) : t('Show {name}', { name: item.name })
          }
          aria-pressed={revealed}
          icon={revealed ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
          onClick={() => setRevealed((prev) => !prev)}
        />
      </div>

      {duplicate !== null && (
        <p className="flex items-start gap-1.5 text-[12px] text-warning">
          <TriangleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          <span>
            {duplicate === 'vault'
              ? t('A secret with this name already exists in the Vault.')
              : t('Another pasted key uses this name.')}
          </span>
        </p>
      )}

      {hasComputer() ? (
        <p className="text-[12px] leading-relaxed text-tertiary">
          {t('Saved encrypted in the Vault on this computer. Never sent to the chat.')}
        </p>
      ) : (
        <VaultInApp />
      )}

      <div className="flex items-center justify-between gap-1.5 border-t border-line-control/60 pt-2">
        <Button
          type="button"
          size="xs"
          variant="ghost"
          disabled={busy}
          className="gap-1 text-error enabled:hover:text-error"
          onClick={() => onRemove(item.id)}
        >
          <Trash2 aria-hidden className="size-3" />
          {t('Remove')}
        </Button>
        <Button
          type="button"
          size="xs"
          variant="secondary"
          disabled={busy}
          onClick={() => setConfirming(true)}
        >
          {t('Paste as text')}
        </Button>
      </div>
    </div>
  )
}
