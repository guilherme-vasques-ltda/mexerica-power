import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { FolderInput, FolderOpen, Globe, X } from 'lucide-react'
import { useId, useRef, useState } from 'react'

import { api } from '../../api'
import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { fieldClass } from '../../components/ui/input-group'
import { AppSelect } from '../../components/ui/select'
import { toast } from '../../components/ui/toast'
import { useThisComputer } from '../../hooks/useThisComputer'
import { t } from '../../i18n'
import { agentTier } from '../../lib/agentName'
import { HomeError } from '../home/client'

import { allowAction, permissionsQuery, removePermission } from './permissions'

import type { AutomationAction, PermissionKind } from './automationAction'
import type { AutomationPermissions as Permissions } from './permissions'

const ICONS = { read_folder: FolderOpen, save_folder: FolderInput, open_site: Globe }

const kindLabel = (kind: PermissionKind) =>
  kind === 'read_folder'
    ? t('Read files in a folder')
    : kind === 'save_folder'
      ? t('Save files in a folder')
      : t('Open a site')

const kindHint = (kind: PermissionKind) =>
  kind === 'read_folder'
    ? t('Say the file names in the instructions: the Bot opens them, but does not list the folder.')
    : kind === 'save_folder'
      ? t(
          'The Bot creates files there. To change a file that exists, also allow reading the folder.',
        )
      : t('Only this exact address, and only to read the page.')

const stateText = (state: Permissions['state']) =>
  state === 'full_access'
    ? t('This Bot has full access and does not ask. The list counts when full access is off.')
    : state === 'not_applied'
      ? t('The AI of this Bot does not ask before each action, so this list does not apply to it.')
      : t('Send the Bot a first message to choose what this automation can do alone.')

/** What the owner lets one scheduled automation do with nobody there. Hidden on older servers. */
export function AutomationPermissions({
  teamId,
  triggerId,
  unsaved,
}: {
  teamId: string
  triggerId: string
  /** The form has changes: saving other instructions would end what is allowed now. */
  unsaved: boolean
}) {
  const { data } = useQuery(permissionsQuery(teamId, triggerId))
  const client = useQueryClient()
  const section = useRef<HTMLFieldSetElement>(null)
  const change = useMutation({
    mutationFn: (request: () => Promise<Permissions>) => request(),
    onSuccess: (next) => client.setQueryData(permissionsQuery(teamId, triggerId).queryKey, next),
  })

  if (!data) return null
  const allow = (action: AutomationAction) =>
    change
      .mutateAsync(() => allowAction(teamId, triggerId, action))
      .then(
        () => true,
        (error: unknown) => {
          if (error instanceof HomeError && error.status === 400)
            toast.error(
              action.kind === 'open_site'
                ? t('Enter the address of one public site, like example.com.')
                : t(
                    'Enter the full path of one folder. Home, system and hidden folders are not accepted.',
                  ),
            )
          else toast.apiError(t('Could not allow it. Try again.'), error)

          return false
        },
      )
  const remove = (id: string) =>
    change.mutate(() => removePermission(teamId, triggerId, id), {
      onSuccess: () => section.current?.focus(),
      onError: (error) => toast.apiError(t('Could not remove it. It is still allowed.'), error),
    })

  return (
    <fieldset
      ref={section}
      tabIndex={-1}
      className="space-y-3 border-t border-line-control pt-3 outline-none"
      disabled={change.isPending}
    >
      <legend className="text-secondary">{t('What this automation can do alone')}</legend>
      <p className="text-xs leading-5 text-secondary">
        {t(
          'With nobody there to answer, a step that needs your permission is skipped. What you allow here goes ahead, only in this automation. Commands, sending and deleting are never included.',
        )}
      </p>
      {data.state !== 'ready' && (
        <p role="status" className="text-xs leading-5 text-status-warning">
          {stateText(data.state)}
        </p>
      )}
      {data.permissions.length > 0 && (
        <ul className="space-y-2">
          {data.permissions.map(({ id, kind, target, current }) => {
            const Icon = ICONS[kind]

            return (
              <li
                key={id}
                className="flex items-start gap-2 rounded-lg border border-line-control p-2.5"
              >
                <Icon aria-hidden size={14} className="mt-0.5 shrink-0 text-secondary" />
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="text-xs text-secondary">{kindLabel(kind)}</p>
                  <p className="break-all text-main">
                    <bdi dir="ltr">{target}</bdi>
                  </p>
                  {!current && (
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-xs text-status-warning">
                        {t('Stopped: the instructions, the conversation or the computer changed.')}
                      </p>
                      {data.state === 'ready' && (
                        <Button
                          type="button"
                          variant="secondary"
                          size="xs"
                          disabled={unsaved}
                          onClick={() => void allow({ kind, target })}
                        >
                          {t('Allow again')}
                        </Button>
                      )}
                    </div>
                  )}
                </div>
                <IconButton
                  type="button"
                  label={t('Stop allowing {target}', { target })}
                  icon={<X aria-hidden />}
                  onClick={() => remove(id)}
                />
              </li>
            )
          })}
        </ul>
      )}
      {data.state === 'ready' && (
        <NewPermission runtimeId={data.runtimeId} unsaved={unsaved} onAllow={allow} />
      )}
    </fieldset>
  )
}

function NewPermission({
  runtimeId,
  unsaved,
  onAllow,
}: {
  runtimeId?: string
  unsaved: boolean
  onAllow: (action: AutomationAction) => Promise<boolean>
}) {
  const here = useThisComputer()
  const [kind, setKind] = useState<PermissionKind>('save_folder')
  const [target, setTarget] = useState('')
  const hint = useId()
  const site = kind === 'open_site'
  const local = runtimeId !== undefined && agentTier({ id: runtimeId, label: '' }, here) === 'local'
  const ready = !unsaved && target.trim() !== ''
  const add = async () => {
    if (ready && (await onAllow({ kind, target: target.trim() }))) setTarget('')
  }
  const choose = async () => {
    const [picked] = await api.selectLocalFolder()

    if (picked) setTarget(picked)
  }

  return (
    <div className="space-y-2">
      <AppSelect
        ariaLabel={t('What to allow')}
        value={kind}
        options={(['save_folder', 'read_folder', 'open_site'] as const).map((value) => ({
          value,
          label: kindLabel(value),
        }))}
        onValueChange={(next) => {
          if ((next === 'open_site') !== site) setTarget('')
          setKind(next as PermissionKind)
        }}
      />
      <div className="flex items-center gap-2">
        <input
          className={`${fieldClass} block h-9 min-w-0 flex-1`}
          dir="ltr"
          spellCheck={false}
          maxLength={4096}
          aria-label={site ? t('Site address') : t('Folder path on the computer of the Bot')}
          aria-describedby={hint}
          placeholder={site ? 'example.com' : t('Full folder path')}
          value={target}
          onChange={(event) => setTarget(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
            event.preventDefault()
            void add()
          }}
        />
        {!site && local && (
          <Button type="button" variant="secondary" size="sm" onClick={() => void choose()}>
            {t('Choose folder')}
          </Button>
        )}
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={!ready}
          onClick={() => void add()}
        >
          {t('Allow')}
        </Button>
      </div>
      <p id={hint} className="text-xs leading-5 text-secondary">
        {unsaved ? t('Save your changes before allowing something new.') : kindHint(kind)}
      </p>
    </div>
  )
}
