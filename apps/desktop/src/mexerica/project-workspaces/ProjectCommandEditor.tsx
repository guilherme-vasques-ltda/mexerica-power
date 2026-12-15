// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useId, useState } from 'react'

import { t } from '../../i18n/index.ts'

import type { CommandDraft, ProjectCommand } from './contract.ts'

export function ProjectCommandEditor({
  command,
  root,
  onSave,
  onCancel,
}: {
  command?: ProjectCommand
  root: string
  onSave: (draft: CommandDraft) => Promise<boolean>
  onCancel: () => void
}) {
  const nameId = useId()
  const [name, setName] = useState(command?.name ?? '')
  const [executable, setExecutable] = useState(command?.executable ?? '')
  const [args, setArgs] = useState(JSON.stringify(command?.args ?? []))
  const [cwd, setCwd] = useState(command?.cwd ?? '.')
  const [autoStart, setAutoStart] = useState(command?.autoStart ?? false)
  const [keepRunning, setKeepRunning] = useState(command?.keepRunning ?? false)
  const [error, setError] = useState(false)
  const [busy, setBusy] = useState(false)
  const shownPath = cwd === '.' || !cwd ? root : root + (root.includes('\\') ? '\\' : '/') + cwd

  async function submit() {
    setError(false)
    setBusy(true)
    try {
      const parsed: unknown = JSON.parse(args)

      if (!Array.isArray(parsed) || !parsed.every((item: unknown) => typeof item === 'string'))
        throw new Error('Invalid argument list')
      await onSave({ name, executable, args: parsed, cwd: cwd || '.', autoStart, keepRunning })
    } catch {
      setError(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form
      className="flex flex-col gap-3 rounded-lg border border-line-control p-3 text-sm"
      aria-label={command ? t('Edit project command') : t('New project command')}
      onSubmit={(event) => {
        event.preventDefault()
        if (!busy) void submit()
      }}
    >
      <fieldset disabled={busy} className="grid gap-3">
        <label htmlFor={nameId}>{t('Name')}</label>
        <input
          id={nameId}
          autoComplete="off"
          className="rounded border border-line-control bg-surface px-2 py-1 focus:border-line-focus"
          required
          maxLength={80}
          value={name}
          onChange={(event) => setName(event.currentTarget.value)}
        />
        <label className="grid gap-1">
          {t('Executable')}
          <input
            required
            autoComplete="off"
            className="rounded border border-line-control bg-surface px-2 py-1 font-mono focus:border-line-focus"
            maxLength={64}
            value={executable}
            onChange={(event) => setExecutable(event.currentTarget.value)}
          />
        </label>
        <label className="grid gap-1">
          {t('Arguments (JSON array of strings)')}
          <textarea
            className="rounded border border-line-control bg-surface px-2 py-1 font-mono focus:border-line-focus"
            spellCheck={false}
            rows={2}
            maxLength={16000}
            value={args}
            onChange={(event) => setArgs(event.currentTarget.value)}
          />
        </label>
        <label className="grid gap-1">
          {t('Relative working directory')}
          <input
            autoComplete="off"
            className="rounded border border-line-control bg-surface px-2 py-1 font-mono focus:border-line-focus"
            value={cwd}
            onChange={(event) => setCwd(event.currentTarget.value)}
          />
        </label>
        <p className="break-all font-mono text-xs text-secondary">{shownPath}</p>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={autoStart}
            onChange={(event) => setAutoStart(event.currentTarget.checked)}
          />
          {t('Start automatically')}
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={keepRunning}
            onChange={(event) => setKeepRunning(event.currentTarget.checked)}
          />
          {t('Keep running')}
        </label>
      </fieldset>
      <p className="text-xs text-secondary">
        {t('Saved commands can run code from the project. Automatic starts require your approval.')}
      </p>
      {error && (
        <p role="alert">
          {t('Could not save command. Check the executable, arguments and directory.')}
        </p>
      )}
      <div className="flex gap-2">
        <button
          type="submit"
          className="rounded border border-line-control px-2 py-1 hover:bg-state-hover"
          disabled={busy}
        >
          {t('Save')}
        </button>
        <button
          type="button"
          className="rounded px-2 py-1 hover:bg-state-hover"
          disabled={busy}
          onClick={onCancel}
        >
          {t('Cancel')}
        </button>
      </div>
    </form>
  )
}
