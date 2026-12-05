import { queryOptions, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, Package } from 'lucide-react'
import { useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { parseAtlasError } from '../../api/errors'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { defaultPackSelection, pendingUpdates, updatable } from './contract'
import { InstallStep, PackRow, UpdatesStep } from './SkillPackSteps'

import type { SkillPack, SkillPackPreview, SkillPackScope, SkillPackUpdate } from './contract'

function capabilityQuery(teamId: string) {
  return queryOptions({
    queryKey: ['team', teamId, 'mexerica-skill-pack-capabilities'] as const,
    queryFn: () => window.api.mexericaSkillPackCapabilities(teamId),
    staleTime: 5 * 60 * 1000,
    retry: false,
  })
}

function packsQuery(teamId: string, scope: SkillPackScope, enabled: boolean) {
  return queryOptions({
    queryKey: ['team', teamId, 'mexerica-skill-packs', scope] as const,
    queryFn: () => window.api.mexericaSkillPacks(teamId, scope),
    // The server checks the sources every few hours; this only picks up what it found.
    refetchInterval: 30 * 60 * 1000,
    enabled,
  })
}

type Step =
  | { kind: 'list' }
  | { kind: 'install'; pack: SkillPack; preview: SkillPackPreview }
  | { kind: 'updates'; pack: SkillPack; updates: SkillPackUpdate[]; reviewId: string }

/** The Skills toolbar's skill packs: official sources, downloaded when a person installs them. */
export function SkillPacks({
  teamId,
  scope,
  disabled,
  onChanged,
}: {
  teamId: string
  scope: SkillPackScope
  disabled: boolean
  onChanged: (name: string | null) => void
}) {
  const queryClient = useQueryClient()
  const offered = useQuery(capabilityQuery(teamId)).data === true
  const [open, setOpen] = useState(false)
  const packs = useQuery(packsQuery(teamId, scope, offered))
  const waiting = (packs.data ?? []).reduce((sum, pack) => sum + pendingUpdates(pack), 0)
  const [step, setStep] = useState<Step>({ kind: 'list' })
  const [selected, setSelected] = useState<string[]>([])
  const [pending, setPending] = useState(false)

  if (!offered) return null

  const refresh = async (name: string | null) => {
    await queryClient.invalidateQueries({ queryKey: ['team', teamId, 'mexerica-skill-packs'] })
    onChanged(name)
  }

  const run = async (title: string, action: () => Promise<void>) => {
    setPending(true)
    try {
      await action()
    } catch (err) {
      if (parseAtlasError(err).code === 'skill_pack_review_required') {
        toast.error(title, t('The skill pack changed or the review expired. Review it again.'))
        setStep({ kind: 'list' })

        return
      }
      if (parseAtlasError(err).code === 'skill_pack_busy') {
        toast.error(title, t('These skills are being changed. Try again in a few minutes.'))

        return
      }
      toast.apiError(title, err)
    } finally {
      setPending(false)
    }
  }

  const choose = (pack: SkillPack) =>
    run(t('Could not read the skill pack'), async () => {
      const preview = await window.api.mexericaSkillPackPreview(teamId, pack.id, scope)

      setSelected(defaultPackSelection(preview))
      setStep({ kind: 'install', pack, preview })
    })

  const install = (pack: SkillPack, preview: SkillPackPreview) =>
    run(t('Could not install the skills'), async () => {
      const { installed } = await window.api.mexericaSkillPackInstall(
        teamId,
        pack.id,
        { commitSha: preview.commitSha, names: selected, reviewId: preview.reviewId },
        scope,
      )

      toast.success(t('Installed {count} skills', { count: String(installed.length) }))
      setStep({ kind: 'list' })
      await refresh(installed.length === 1 ? (installed[0]?.name ?? null) : null)
    })

  const checkUpdates = (pack: SkillPack) =>
    run(t('Could not check for updates'), async () => {
      const { updates, reviewId } = await window.api.mexericaSkillPackUpdates(
        teamId,
        pack.id,
        scope,
      )

      setSelected(updates.filter((u) => updatable(u) && !u.edited).map((u) => u.name))
      setStep({ kind: 'updates', pack, updates, reviewId })
    })

  const update = (pack: SkillPack, updates: SkillPackUpdate[], reviewId: string) =>
    run(t('Could not update the skills'), async () => {
      const chosen = updates.filter((u) => selected.includes(u.name) && u.latestCommit)
      const { updated } = await window.api.mexericaSkillPackUpdate(
        teamId,
        pack.id,
        {
          names: chosen.map((u) => u.name),
          overwriteEdited: chosen.filter((u) => u.edited).map((u) => u.name),
          commits: Object.fromEntries(chosen.map((u) => [u.name, u.latestCommit ?? ''])),
          reviewId,
        },
        scope,
      )

      toast.success(t('Updated {count} skills', { count: String(updated.length) }))
      setStep({ kind: 'list' })
      await refresh(null)
    })

  const remove = (pack: SkillPack) =>
    run(t('Could not remove the skills'), async () => {
      const { removed } = await window.api.mexericaSkillPackRemove(
        teamId,
        pack.id,
        undefined,
        scope,
      )

      toast.success(t('Removed {count} skills', { count: String(removed.length) }))
      await refresh(null)
    })

  const close = () => {
    if (pending) return
    setOpen(false)
    setStep({ kind: 'list' })
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="h-7 px-2 flex items-center gap-1.5 rounded-md text-[12px] text-secondary hover:text-main hover:bg-state-hover disabled:text-tertiary"
        title={
          waiting > 0
            ? t('Update available for {count} skills', { count: String(waiting) })
            : t('Install skill packs from official sources')
        }
      >
        <Package className="w-3.5 h-3.5" strokeWidth={2} />
        <span>{t('Skill packs')}</span>
        {waiting > 0 && <span className="h-1.5 w-1.5 rounded-full bg-status-warning" />}
      </button>
      <Modal
        open={open}
        onClose={close}
        title={t('Skill packs')}
        description={t(
          'Skills are downloaded from the official repository when you install them, at the version shown. Nothing runs during the install.',
        )}
        width={560}
        closeOnBackdrop={false}
        footer={
          <div className="flex items-center justify-end gap-2 px-5 py-4">
            {pending && <Loader2 className="mr-auto h-3.5 w-3.5 animate-spin" strokeWidth={2} />}
            {step.kind === 'list' ? (
              <Button type="button" size="sm" disabled={pending} onClick={close}>
                {t('Done')}
              </Button>
            ) : (
              <>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={pending}
                  onClick={() => setStep({ kind: 'list' })}
                >
                  {t('Back')}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={pending || selected.length === 0}
                  onClick={() =>
                    void (step.kind === 'install'
                      ? install(step.pack, step.preview)
                      : update(step.pack, step.updates, step.reviewId))
                  }
                >
                  {step.kind === 'install' ? t('Install') : t('Update')}
                </Button>
              </>
            )}
          </div>
        }
      >
        <div className="px-5 py-2">
          {step.kind === 'install' && (
            <InstallStep preview={step.preview} selected={selected} onChoose={setSelected} />
          )}
          {step.kind === 'updates' && (
            <UpdatesStep updates={step.updates} selected={selected} onChoose={setSelected} />
          )}
          {step.kind === 'list' &&
            (packs.isPending ? (
              <Loader2 className="my-3 h-3.5 w-3.5 animate-spin" strokeWidth={2} />
            ) : (
              (packs.data ?? []).map((pack) => (
                <PackRow
                  key={pack.id}
                  pack={pack}
                  busy={pending}
                  disabled={disabled}
                  onInstall={() => void choose(pack)}
                  onUpdates={() => void checkUpdates(pack)}
                  onRemove={() => void remove(pack)}
                />
              ))
            ))}
        </div>
      </Modal>
    </>
  )
}
