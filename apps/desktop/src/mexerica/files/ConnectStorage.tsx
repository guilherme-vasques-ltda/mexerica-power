import clsx from 'clsx'
import { ChevronLeft } from 'lucide-react'
import { useState } from 'react'

import { AppAlertDialog } from '../../components/ui/alert-dialog'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { LoadFailed, SectionHeader } from '../../views/settings/shared'
import { inputClasses } from '../../views/settings/styles'

import { connectDraft, connectProblems, serviceGuide } from './connect'
import { problemText, serviceHelp } from './connect-help'
import { ServiceLogo, ServicePicker, ServiceSteps } from './ServicePicker'
import { useConnectChange, useConnectPage } from './use-storage-place'

import type {
  ConnectedBucket,
  ConnectField,
  ConnectInput,
  ServiceId,
  StorageService,
} from './connect'

/** The bucket in use: which one, the end of its key, and whether it must be connected again. */
function ConnectedCard({
  connection,
  busy,
  onChange,
  onDisconnect,
}: {
  connection: ConnectedBucket
  busy: boolean
  onChange: () => void
  onDisconnect: () => void
}) {
  return (
    <section
      className="space-y-1.5 rounded-lg border border-line-control px-3 py-2.5"
      data-testid="storage-connected"
    >
      <p className="flex items-center gap-2.5 text-[13px] font-medium text-main">
        <ServiceLogo id={connection.service} />
        {t('Connected: “{bucket}” ({service})', {
          bucket: connection.bucket,
          service: connection.label,
        })}
      </p>
      {connection.keyTail && (
        <p className="text-[12px] text-secondary">
          {t('Key ending in {tail}', { tail: connection.keyTail })}
        </p>
      )}
      {connection.state === 'reconnect' && (
        <p className="text-[12px] text-warning">{t('Your bucket needs to be connected again.')}</p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <Button size="sm" variant="secondary" disabled={busy} onClick={onChange}>
          {t('Change')}
        </Button>
        <Button size="sm" variant="ghost" disabled={busy} onClick={onDisconnect}>
          {t('Disconnect')}
        </Button>
      </div>
    </section>
  )
}

/** Where the value is in the service's panel: closed until the person asks. */
function WhereToFind({ children }: { children: string }) {
  return (
    <details className="group text-[12px] text-tertiary">
      <summary className="w-fit cursor-pointer list-none rounded text-secondary underline underline-offset-2 outline-none hover:text-main focus-visible:ring-2 focus-visible:ring-line-focus [&::-webkit-details-marker]:hidden">
        {t('Where do I find this?')}
      </summary>
      <p className="mt-1.5 leading-relaxed">{children}</p>
    </details>
  )
}

const FIELDS: { key: ConnectField; label: () => string; secret?: true }[] = [
  { key: 'bucket', label: () => t('Bucket name') },
  { key: 'region', label: () => t('Region') },
  { key: 'endpoint', label: () => t('Address') },
  { key: 'accessKeyId', label: () => t('Access key') },
  { key: 'secretAccessKey', label: () => t('Secret access key'), secret: true },
]

const KEY_EXAMPLES: Record<ServiceId, string> = {
  r2: 'a1b2c3…',
  aws: 'AKIA…',
  b2: '004a1b2c…',
  bunny: 'team-files',
  mamute: 'MAMU…',
}

/** The service picker, the fields that service needs with where to find each, and the test. */
function ConnectForm({
  services,
  initial,
  changing,
  busy,
  onSubmit,
  onCancel,
}: {
  services: StorageService[]
  initial: ConnectInput
  changing: boolean
  busy: boolean
  onSubmit: (input: ConnectInput) => void
  onCancel?: () => void
}) {
  const [input, setInput] = useState(initial)
  const [wrong, setWrong] = useState<ConnectField[]>([])
  const service = services.find((item) => item.id === input.service) ?? services[0]

  if (!service) return null
  const guide = serviceGuide(service.id)
  const help = serviceHelp(service.id)
  const hints: Record<ConnectField, string> = {
    bucket: help.bucket,
    region: help.place,
    endpoint: help.place,
    accessKeyId: help.keys,
    secretAccessKey: '',
  }
  const notes: Partial<Record<ConnectField, string>> = {
    secretAccessKey: changing ? t('Enter the secret key again to save the change.') : undefined,
  }
  const examples: Record<ConnectField, string> = {
    bucket: 'team-files',
    region: guide.example,
    endpoint: guide.example,
    accessKeyId: KEY_EXAMPLES[service.id],
    secretAccessKey: '',
  }
  const fields = FIELDS.filter(({ key }) =>
    key === 'region'
      ? guide.place === 'region'
      : key === 'endpoint'
        ? guide.place === 'endpoint'
        : true,
  )
  const set = (key: ConnectField, value: string) => {
    setInput((current) => ({ ...current, [key]: value }))
    setWrong((current) => current.filter((field) => field !== key))
  }

  const submit = (event: React.SubmitEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy) return
    const problems = connectProblems(input)
    const first = fields.find(({ key }) => problems.includes(key))

    setWrong(problems)
    if (first) {
      toast.error(
        t('Could not connect your storage'),
        `${first.label()}: ${problemText(first.key, service.id, service.label)}`,
      )

      return
    }
    onSubmit(input)
  }

  return (
    <form className="space-y-6" onSubmit={submit} data-testid="storage-connect-form">
      <div>
        <p id="storage-service-label" className="text-[12.5px] font-medium text-secondary">
          {t('Choose the service')}
        </p>
        <p className="mb-2 text-[12px] text-tertiary">{t('You pay the service directly.')}</p>
        <ServicePicker
          services={services}
          selected={service.id}
          onPick={(picked) => {
            setInput((current) => ({ ...current, service: picked, region: '', endpoint: '' }))
            setWrong([])
          }}
        />
        {help.note && <p className="mt-2 text-[12px] text-secondary">{help.note}</p>}
      </div>
      <ServiceSteps service={service} steps={help.steps} />
      <div className="space-y-4">
        {fields.map(({ key, label, secret }) => (
          <div key={key} className="space-y-1.5">
            <label
              htmlFor={`storage-${key}`}
              className="block text-[12.5px] font-medium text-secondary"
            >
              {label()}
            </label>
            <input
              id={`storage-${key}`}
              type={secret ? 'password' : 'text'}
              autoComplete="off"
              spellCheck={false}
              name={key}
              value={input[key]}
              placeholder={secret ? undefined : t('Example: {example}', { example: examples[key] })}
              aria-invalid={wrong.includes(key) ? true : undefined}
              onChange={(event) => set(key, event.target.value)}
              className={clsx(
                inputClasses,
                key !== 'bucket' && 'font-mono',
                wrong.includes(key) && 'border-warning',
              )}
            />
            {notes[key] && <p className="text-[12px] text-tertiary">{notes[key]}</p>}
            {hints[key] && <WhereToFind>{hints[key]}</WhereToFind>}
          </div>
        ))}
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        {onCancel && (
          <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={onCancel}>
            {t('Cancel')}
          </Button>
        )}
        <Button type="submit" size="sm" disabled={busy}>
          {busy ? t('Testing your bucket…') : t('Test and save')}
        </Button>
      </div>
    </form>
  )
}

/**
 * "Connect my storage" (MEP-1270), a page of Files and storage: the person picks the service,
 * fills what it needs with where to find each value, and the server tests the bucket before it
 * saves. Once connected it shows the bucket, and changes or disconnects it.
 */
export function ConnectStoragePage({ teamId, onBack }: { teamId: string; onBack: () => void }) {
  const page = useConnectPage(teamId)
  const change = useConnectChange(teamId)
  const [editing, setEditing] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const connection = page.data?.connection ?? null
  const services = page.data?.services ?? []
  const live = connection && connection.state !== 'retired' ? connection : null

  const connect = (input: ConnectInput) =>
    change.mutate(
      { kind: 'connect', input },
      {
        onSuccess: () => {
          setEditing(false)
          toast.success(t('Your storage is connected'))
        },
        onError: (err) => toast.apiError(t('Could not connect your storage'), err),
      },
    )

  return (
    <div className="space-y-5" data-testid="storage-connect-page">
      <Button size="xs" variant="ghost" onClick={onBack}>
        <ChevronLeft className="size-3.5" strokeWidth={1.8} />
        {t('Files and storage')}
      </Button>
      <SectionHeader
        title={t('Connect my storage')}
        description={t(
          "Your Bots' new files go to a storage space of yours. Mexerica tests it before saving.",
        )}
      />
      {page.isPending && <p className="text-[13px] text-tertiary">{t('Loading…')}</p>}
      {page.isError && (
        <LoadFailed
          message={t('Could not load your storage.')}
          onRetry={() => void page.refetch()}
        />
      )}
      {page.isSuccess && live && !editing && (
        <ConnectedCard
          connection={live}
          busy={change.isPending}
          onChange={() => setEditing(true)}
          onDisconnect={() => setConfirming(true)}
        />
      )}
      {page.isSuccess && (!live || editing) && (
        <ConnectForm
          key={editing ? 'change' : 'new'}
          services={services}
          initial={connectDraft(services, editing ? live : null)}
          changing={editing}
          busy={change.isPending}
          onSubmit={connect}
          onCancel={editing ? () => setEditing(false) : undefined}
        />
      )}
      <AppAlertDialog
        open={confirming}
        destructive
        title={t('Disconnect your storage?')}
        description={t(
          'New files go back to Mexerica storage. The files already in your bucket stay there and keep opening in the app. Nothing in your bucket is deleted.',
        )}
        confirmLabel={t('Disconnect')}
        onConfirm={async () => {
          try {
            await change.mutateAsync({ kind: 'disconnect' })
            toast.success(t('Your storage was disconnected'))
          } catch (err) {
            toast.apiError(t('Could not disconnect your storage'), err)
          }
        }}
        onClose={() => setConfirming(false)}
      />
    </div>
  )
}
