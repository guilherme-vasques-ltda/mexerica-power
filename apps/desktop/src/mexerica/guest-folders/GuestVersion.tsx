import { Collapsible } from '@base-ui/react/collapsible'
import { useState } from 'react'

import { Button } from '../../components/ui/button.tsx'
import { toast } from '../../components/ui/toast.ts'
import { t } from '../../i18n/index.ts'
import { workspaceRequest } from '../project-workspaces/projectWorkspaceClient.ts'

import { filesLabel, hiddenLabel, when } from './format.ts'
import { useGuestWrite } from './queries.ts'

import type { GuestFolder, GuestPreview } from '../../../shared/mexerica/guest-folders.ts'
import type { ChangedFileView } from '../../../shared/mexerica/task-changes.ts'

type Ready = Extract<GuestPreview, { state: 'ready' }>

function PreviewFile({ file }: { file: ChangedFileView }) {
  return (
    <li>
      <Collapsible.Root>
        <Collapsible.Trigger className="flex w-full cursor-pointer items-baseline gap-2 rounded px-1.5 py-1 text-start outline-none hover:bg-state-hover focus-visible:ring-1 focus-visible:ring-line-focus">
          <code dir="ltr" className="min-w-0 flex-1 break-all text-start text-[12px]">
            {file.previousPath ? `${file.previousPath} → ${file.path}` : file.path}
          </code>
          <span dir="ltr" className="shrink-0 text-[12px] text-tertiary">
            +{file.additions} −{file.deletions}
          </span>
        </Collapsible.Trigger>
        <Collapsible.Panel>
          {file.patch ? (
            <pre
              dir="ltr"
              className="m-1 max-h-48 overflow-auto rounded-md bg-surface-sunken p-2 text-start text-[11.5px] leading-4"
            >
              {file.patch}
            </pre>
          ) : (
            <p className="px-1.5 py-1 text-[12px] text-tertiary">{t('Content not included')}</p>
          )}
        </Collapsible.Panel>
      </Collapsible.Root>
    </li>
  )
}

function Preview({ preview }: { preview: Ready }) {
  return (
    <>
      <p className="text-[12px] text-secondary">
        {t('Check before publishing: a password written in an ordinary file can go unnoticed.')}
      </p>
      {preview.files.length === 0 ? (
        <p role="status" className="text-secondary">
          {t('There are no changes to publish.')}
        </p>
      ) : (
        <ul className="max-h-56 overflow-auto rounded-md border border-line-control p-1">
          {preview.files.map((file) => (
            <PreviewFile key={file.path} file={file} />
          ))}
        </ul>
      )}
      {preview.hidden > 0 && <p className="text-[12px]">{hiddenLabel(preview.hidden)}</p>}
      {preview.omittedFiles > 0 && (
        <p className="text-[12px]">
          {t('{n} changed files did not fit and are left out.', { n: preview.omittedFiles })}
        </p>
      )}
    </>
  )
}

/** The version guests read, and the preview and click that replace it. */
export function GuestVersion({
  teamId,
  sessionId,
  copyId,
  version,
}: {
  teamId: string
  sessionId: string
  /** Absent when the conversation has no isolated copy ready to read. */
  copyId?: string
  version: GuestFolder['version']
}) {
  const [preview, setPreview] = useState<Ready | null>(null)
  const [reading, setReading] = useState(false)
  const publish = useGuestWrite(teamId, sessionId, (digest: string) =>
    workspaceRequest('project-workspaces:guest-publish', teamId, {
      id: copyId!,
      sessionId,
      digest,
    }),
  )

  async function read() {
    setReading(true)
    try {
      const next = await workspaceRequest('project-workspaces:guest-preview', teamId, {
        id: copyId!,
        sessionId,
      })

      setPreview(next.state === 'ready' ? next : null)
      if (next.state !== 'ready')
        toast.error(t('Could not read the changes'), t('The copy is busy or unavailable.'))
    } catch {
      setPreview(null)
      toast.error(t('Could not read the changes'), t('Nothing was published.'))
    } finally {
      setReading(false)
    }
  }

  function send(digest: string) {
    publish.mutate(digest, {
      onSuccess: (result) => {
        if (result.state === 'changed') {
          toast.info(t('The files changed. Check the preview again.'))
          void read()

          return
        }
        setPreview(null)
        toast.success(
          t('Version published'),
          result.hiddenPaths.length > 0
            ? t('The server hid the content of: {files}', { files: result.hiddenPaths.join(', ') })
            : undefined,
        )
      },
      onError: (error) =>
        toast.apiError(t('Could not publish'), error, {
          fallback: t('Check your connection and try again.'),
        }),
    })
  }

  return (
    <section className="flex flex-col gap-2">
      <h3 className="font-medium">{t('What guests see')}</h3>
      <p role="status" className="text-secondary">
        {version
          ? `${t('Published {date}', { date: when(version.publishedAt) })} · ${filesLabel(version.files)}`
          : t('Nothing published yet')}
      </p>
      {preview && <Preview preview={preview} />}
      {copyId ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={reading || publish.isPending}
            onClick={() => void read()}
          >
            {t('Preview changes')}
          </Button>
          {preview && (
            <Button
              type="button"
              size="sm"
              disabled={reading || publish.isPending}
              onClick={() => send(preview.digest)}
            >
              {t('Publish this version')}
            </Button>
          )}
          <span className="text-[12px] text-tertiary">
            {t('Nothing leaves this computer until you publish.')}
          </span>
        </div>
      ) : (
        <p className="text-[12px] text-tertiary">
          {t('This conversation has no isolated copy ready to publish.')}
        </p>
      )}
    </section>
  )
}
