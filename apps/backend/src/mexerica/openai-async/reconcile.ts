import { logEvent } from '@/lib/observability'

import { terminal } from './contract'
import { batchResults, ProviderError, resultItem } from './provider'

import type { Outcome, ResultItem } from './contract'
import type { Provider, Remote } from './provider'
import type { change, Job } from './store'

type Deps = {
  canRun: (job: Job) => Promise<boolean>
  canStart: () => boolean
  change: typeof change
  provider: (job: Job) => Provider
  input: (job: Job) => string[]
  sealResult: (job: Job, items: ResultItem[]) => Job['output']
  notify: (job: Job) => Promise<void>
  now: () => number
}

const canSubmit = {
  cancelRequested: { $exists: false },
  deleteRequested: { $exists: false },
}
const noDelete = { deleteRequested: { $exists: false } }
const next = (deps: Deps) => new Date(deps.now() + 45_000)

async function finish(deps: Deps, job: Job, outcome: Outcome, items?: ResultItem[]) {
  const output = items ? deps.sealResult(job, items) : undefined
  const completed = await deps.change(
    job,
    {
      $set: {
        phase: 'finished',
        outcome,
        nextAt: new Date(deps.now()),
        ...(output ? { output } : {}),
      },
      $unset: { input: '' },
    },
    noDelete,
  )

  if (completed) await deps.notify(job)
}

async function submitOnce(deps: Deps, job: Job, provider: Provider) {
  const running = await deps.change(
    job,
    { $set: { phase: 'sending' }, $unset: { input: '' } },
    canSubmit,
  )

  if (!running) return
  const input = deps.input(job)
  let remote: Remote

  try {
    if (job.kind === 'response') {
      const prompt = input[0]

      if (!prompt) throw new Error('Missing request text')
      remote = await provider.response(prompt)
    } else {
      const file = await provider.upload(input)
      const saved = await deps.change(job, { $set: { files: [file] } })

      if (!saved || !(await deps.canRun(job))) return
      if (!deps.canStart() || !(await deps.change(job, { $set: { files: [file] } }, canSubmit))) {
        await finish(deps, job, 'cancelled')

        return
      }
      remote = await provider.batch(file)
    }
    if (!remote.id.startsWith(job.kind === 'response' ? 'resp_' : 'batch_'))
      throw new ProviderError()
  } catch (error) {
    if (!(error instanceof ProviderError)) throw error
    const rejected = [400, 401, 403, 404, 422, 429].includes(error.status)

    await finish(deps, job, rejected ? 'failed' : 'uncertain')

    return
  }

  await deps.change(job, {
    $set: { phase: 'running', remoteId: remote.id, nextAt: new Date(deps.now()) },
  })
}

function artifactFiles(job: Job, remote: Remote): string[] {
  return [...new Set([...(job.files ?? []), remote.output_file_id, remote.error_file_id])].filter(
    (id): id is string => Boolean(id && /^file[-_]/u.test(id)),
  )
}

async function clean(deps: Deps, job: Job, provider: Provider | undefined, deleted: boolean) {
  if (provider) {
    for (const file of job.files ?? []) await provider.remove(file)
    if (job.remoteId?.startsWith('resp_')) await provider.remove(job.remoteId)
  }

  await deps.change(
    job,
    {
      ...(deleted ? { $set: { phase: 'deleted' } } : {}),
      $unset: {
        input: '',
        key: '',
        remoteId: '',
        files: '',
        nextAt: '',
        ...(deleted ? { output: '', outcome: '', seen: '' } : {}),
      },
    },
    deleted ? {} : noDelete,
  )
}

async function collect(deps: Deps, job: Job, remote: Remote, provider: Provider, files: string[]) {
  const file = remote.output_file_id
  const items =
    job.kind === 'response'
      ? [resultItem(remote, 0)]
      : batchResults(file && files.includes(file) ? await provider.output(file) : '', job.count)
  let outcome: Outcome = remote.status === 'cancelled' ? 'cancelled' : 'failed'

  if (items.every((item) => item.status === 'completed') && remote.status === 'completed')
    outcome = 'completed'
  else if (items.some((item) => item.text)) outcome = 'partial'

  await finish(deps, job, outcome, items)
}

async function reconcile(
  deps: Deps,
  job: Job & { remoteId: string },
  provider: Provider,
  deleted: boolean,
) {
  let remote: Remote

  try {
    remote = await provider.read(job.remoteId)
  } catch (error) {
    if (error instanceof ProviderError && error.status === 404) {
      if (deleted) await clean(deps, job, provider, true)
      else await finish(deps, job, 'uncertain')
    } else if (!deleted && job.deadline.getTime() <= deps.now()) {
      await finish(deps, job, 'uncertain')
    } else {
      throw error
    }

    return
  }
  if (!terminal.has(remote.status)) {
    if (
      remote.status !== 'cancelling' &&
      (deleted || job.cancelRequested || job.deadline.getTime() <= deps.now())
    )
      await provider.cancel(remote.id)

    return
  }

  const files = artifactFiles(job, remote)

  if (files.length && !(await deps.change(job, { $set: { files } }))) return
  if (deleted) await clean(deps, { ...job, files }, provider, true)
  else await collect(deps, job, remote, provider, files)
}

export async function advance(deps: Deps, job: Job) {
  let deleted = job.deleteRequested ?? false

  try {
    deleted ||= !(await deps.canRun(job))
    const provider = job.key ? deps.provider(job) : undefined
    const rescheduled = await deps.change(job, { $set: { nextAt: next(deps) } })

    if (!rescheduled) return
    if (job.phase === 'finished' || (deleted && !job.remoteId)) {
      await clean(deps, job, provider, deleted)
    } else if (job.remoteId && provider) {
      await reconcile(deps, { ...job, remoteId: job.remoteId }, provider, deleted)
    } else if (job.phase === 'sending') {
      await finish(deps, job, 'uncertain')
    } else if (job.cancelRequested || !deps.canStart() || job.deadline.getTime() <= deps.now()) {
      await finish(deps, job, 'cancelled')
    } else if (provider) {
      await submitOnce(deps, job, provider)
    }
  } catch (error) {
    if (error instanceof ProviderError && [401, 403].includes(error.status)) {
      if (deleted || job.phase === 'finished') await clean(deps, job, undefined, deleted)
      else await finish(deps, job, 'uncertain')
    } else {
      logEvent('warn', 'mexerica.openai_async.reconcile_failed')
    }
  } finally {
    await deps.change(job, { $unset: { lease: '', leaseUntil: '' } })
  }
}
