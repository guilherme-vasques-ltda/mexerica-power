import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Compass, Loader2, Search } from 'lucide-react'
import { useState } from 'react'

import { acceptedNames, canInstall, verdictOf } from '../../../shared/mexerica/skill-verdict.ts'
import { api } from '../../api'
import { useDebouncedValue } from '../../components/agent/panel/historyPageHooks'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { InputGroup, InputGroupInput } from '../../components/ui/input-group'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { useSkillRun } from '../use-skill-run'

import { discoverCapabilityQuery } from './capability'
import { namedCategories } from './contract'
import { CategoryChips, PreviewStep, SkillCard } from './DiscoverParts'

import type { DiscoverPreview, DiscoverScope, DiscoverSkill } from './contract'
import type { ReactNode } from 'react'

/** The Skills toolbar's Discover: skills found on skills.sh, installed from their author's GitHub. */
export function SkillsDiscover({
  teamId,
  scope,
  disabled,
  onInstalled,
  trigger,
}: {
  teamId: string
  scope: DiscoverScope
  disabled: boolean
  onInstalled: (name: string | null) => void
  /** What opens the catalog, in place of the toolbar button. */
  trigger?: (open: () => void) => ReactNode
}) {
  const offered = useQuery(discoverCapabilityQuery(teamId)).data ?? null
  const categories = namedCategories(offered ?? [])
  const [open, setOpen] = useState(false)
  const [typed, setTyped] = useState('')
  const query = useDebouncedValue(typed.trim(), 400)
  const [category, setCategory] = useState('popular')
  const [preview, setPreview] = useState<DiscoverPreview | null>(null)
  const { pending, run } = useSkillRun()
  const results = useQuery({
    queryKey: ['team', teamId, 'mexerica-skills-discover', query, category] as const,
    queryFn: () => window.api.mexericaSkillsDiscoverSearch(teamId, query, category),
    staleTime: 10 * 60 * 1000,
    retry: false,
    placeholderData: keepPreviousData,
    enabled: open && offered !== null,
  })

  if (offered === null) return null

  const choose = (id: string) =>
    run(t('Could not read the skill'), async () => {
      setPreview(await window.api.mexericaSkillsDiscoverPreview(teamId, id, scope))
    })
  const install = (from: DiscoverPreview) =>
    run(t('Could not install the skills'), async () => {
      const { installed } = await api.teamSkillsGithubInstall(
        teamId,
        {
          source: from.source,
          commitSha: from.commitSha,
          names: [from.skill.name],
          accepted: acceptedNames([from.skill], [from.skill.name]),
        },
        scope,
      )

      toast.success(t('Installed {count} skills', { count: String(installed.length) }))
      setPreview(null)
      onInstalled(installed[0]?.name ?? null)
    })
  const title = () => {
    if (!preview) return t('Discover skills')
    const { name } = preview.skill

    return canInstall(preview.skill) ? t('Install {name}', { name }) : name
  }
  const warned = preview !== null && verdictOf(preview.skill) === 'attention'
  const close = () => {
    if (pending) return
    setOpen(false)
    setPreview(null)
  }

  return (
    <>
      {trigger ? (
        trigger(() => setOpen(true))
      ) : (
        <button
          type="button"
          disabled={disabled}
          onClick={() => setOpen(true)}
          className="h-7 px-2 flex items-center gap-1.5 rounded-md text-[12px] text-secondary hover:text-main hover:bg-state-hover disabled:text-tertiary"
          title={t('Find skills shared on skills.sh')}
        >
          <Compass className="w-3.5 h-3.5" strokeWidth={2} />
          <span>{t('Discover')}</span>
        </button>
      )}
      <Modal
        open={open}
        onClose={close}
        title={title()}
        description={
          preview
            ? t(
                "It comes from its author's GitHub. Nothing runs when it is installed, only when it is used.",
              )
            : t(
                "Skills shared on skills.sh. Each one is installed from its author's GitHub repository.",
              )
        }
        width={preview ? 560 : 820}
        closeOnBackdrop={false}
        footer={
          <div className="flex items-center justify-end gap-2 px-5 py-4">
            {pending && <Loader2 className="mr-auto h-3.5 w-3.5 animate-spin" strokeWidth={2} />}
            {preview ? (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={pending}
                  onClick={() => setPreview(null)}
                >
                  {t('Back')}
                </Button>
                {canInstall(preview.skill) && (
                  <Button
                    type="button"
                    size="sm"
                    variant={warned ? 'secondary' : 'primary'}
                    disabled={pending}
                    onClick={() => void install(preview)}
                  >
                    {warned ? t('Install anyway') : t('Install')}
                  </Button>
                )}
              </>
            ) : (
              <Button type="button" size="sm" disabled={pending} onClick={close}>
                {t('Done')}
              </Button>
            )}
          </div>
        }
      >
        <div className="px-5 py-2">
          {preview ? (
            <PreviewStep teamId={teamId} preview={preview} />
          ) : (
            <div className="flex flex-col gap-3">
              <InputGroup
                render={<label />}
                className="flex h-8 items-center gap-2 rounded-md border border-line-control bg-surface px-2"
              >
                <Search className="h-3.5 w-3.5 shrink-0 text-tertiary" strokeWidth={1.8} />
                <InputGroupInput
                  value={typed}
                  onChange={(event) => setTyped(event.target.value)}
                  placeholder={t('Search skills')}
                  aria-label={t('Search skills')}
                  maxLength={100}
                  className="text-[13px] text-main placeholder:text-tertiary"
                />
              </InputGroup>
              {!query && (
                <CategoryChips categories={categories} active={category} onPick={setCategory} />
              )}
              <Results
                state={results}
                busy={pending}
                disabled={disabled}
                onInstall={(id) => void choose(id)}
              />
            </div>
          )}
        </div>
      </Modal>
    </>
  )
}

function Results({
  state,
  busy,
  disabled,
  onInstall,
}: {
  state: { data?: DiscoverSkill[]; isPending: boolean; isError: boolean }
  busy: boolean
  disabled: boolean
  onInstall: (id: string) => void
}) {
  if (state.isPending) return <Loader2 className="my-3 h-3.5 w-3.5 animate-spin" strokeWidth={2} />
  if (state.isError)
    return (
      <p className="py-6 text-center text-[12px] text-tertiary">
        {t('skills.sh did not answer. Try again in a moment.')}
      </p>
    )
  if (!state.data?.length)
    return (
      <p className="py-6 text-center text-[12px] text-tertiary">
        {t('No skills match your search.')}
      </p>
    )

  return (
    <div className="grid max-h-[460px] grid-cols-3 gap-2 overflow-auto pb-2">
      {state.data.map((skill) => (
        <SkillCard
          key={skill.id}
          skill={skill}
          disabled={busy || disabled}
          onInstall={() => onInstall(skill.id)}
        />
      ))}
    </div>
  )
}
