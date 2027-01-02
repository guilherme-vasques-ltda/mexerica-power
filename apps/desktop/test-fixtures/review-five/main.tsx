import '@fontsource-variable/nunito'
import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'

import type { SessionConfigState, SessionConfigSelection } from '../../src/api/session-config-types'
import type { PendingReview } from '../../src/mexerica/gmail-review/contract'

const params = new URLSearchParams(location.search)
const locale = params.get('locale') ?? 'pt-BR'
const light = params.get('theme') !== 'dark'
const round = Number(params.get('round') ?? 1)
const changed = round % 2 === 1
const teamId = 'test-team'
const userId = 'test-user'
const runtimeId = 'test-runtime'
const sessionId = `fixture-${round}`
const modelId = 'model'
const model = {
  kind: 'model' as const,
  id: modelId,
  name: 'Model',
  currentValue: 'one',
  options: [
    { value: 'one', name: 'Citrus One' },
    { value: 'two', name: 'Citrus Two' },
  ],
}
const settings: SessionConfigState = { status: 'ready', options: [model] }
const closedReview = { from: 'person@example.test', to: 'team@example.test' }
const review: PendingReview = {
  ...closedReview,
  approvalId: 'fake-review',
  kind: 'gmail.send.v1',
  expiresAt: '2099-01-01T12:10:00.000Z',
  recipientSource: changed ? { message: true, outside: 'mail' } : { message: false },
  revision: 'gmail.send.v1:fixture',
  subject: 'Shipment for the sample project',
  body: 'Please confirm the date of this test shipment.',
  status: 'pending',
}
const reviewUrl = `https://github.com/example/test-project/pull/${round}`
const watch = { enabled: true, status: 'green', attempts: 0 }
const pull = {
  id: 'review',
  provider: 'github',
  title: 'Review the sample project',
  repository: 'example/test-project',
  url: reviewUrl,
  number: round,
  linkedAt: '2099-01-01T10:00:00.000Z',
  state: 'open',
  watch,
}
const readouts: { gmail: unknown[]; restore: unknown[][]; model: string[]; watch: boolean[] } = {
  gmail: [],
  restore: [],
  model: [],
  watch: [],
}
const brief = {
  items: changed
    ? [
        {
          id: 'digest.2099-01-01',
          kind: 'digest',
          source: 'tasks',
          title: 'Day summary • fixture',
          detail: 'Two open tasks, one updated.',
          at: '2099-01-01T10:00:00.000Z',
          urgent: false,
          held: false,
          verified: [],
          unverified: [],
        },
      ]
    : [],
  preferences: {
    calendar: false,
    email: false,
    git: false,
    focus: false,
    digest: true,
    quietStart: 1320,
    quietEnd: 480,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  },
  preferencesSaved: true,
  sources: { calendar: 'off', email: 'off', git: 'off' },
  quiet: false,
  interrupt: false,
  cadence: { everyDays: 1, ignored: 0 },
}

localStorage.setItem('nuphos.locale', locale)
localStorage.setItem('atlas.theme', light ? 'light' : 'dark')
localStorage.setItem('nuphos.theme', light ? 'light' : 'dark')
document.documentElement.classList.toggle('light', light)
document.documentElement.dir = locale === 'ur' ? 'rtl' : 'ltr'

const answers: Record<string, unknown> = {
  apiUrlSync: () => 'https://example.invalid',
  agentGetSessionResources: async () => ({
    resources: [
      pull,
      { ...pull, id: 'mismatched', title: 'Wrong project', repository: 'example/other-project' },
    ],
    canManage: changed,
  }),
  agentSetSessionResourceWatch: async (_s: string, _t: string, _r: string, enabled: boolean) => {
    readouts.watch.push(enabled)

    return { resource: { ...pull, watch: { ...watch, enabled, status: 'paused' } } }
  },
  mexericaBerga: async () => ({ ok: true, value: brief }),
  mexericaSkillRestore: async (...args: unknown[]) => {
    readouts.restore.push(args)

    return { name: 'sample', revision: 'restore-fixture' }
  },
  agentGetSessionConfig: async () => settings,
  localRuntimeRefreshModels: async () => {},
  atlasGetRuntimeModelConfig: async () => settings,
  agentSetSessionConfig: async (_s: string, _t: string, selection: SessionConfigSelection) => {
    readouts.model.push(selection.value)
    model.currentValue = selection.value

    return { ...settings, options: [{ ...model }] }
  },
}
const fallback = (key: string) =>
  key === 'then'
    ? undefined
    : key.startsWith('on') || key === 'subscribe'
      ? () => () => {}
      : async () => null

window.api = new Proxy(answers, {
  get: (known, key: string) => known[key] ?? fallback(key),
}) as unknown as typeof window.api

await import('../../src/index.css')
await import('../../src/mexerica/theme/rtl.css')
await import('../../src/mexerica/projects-area/projects-area.css')
const { ToastProvider } = await import('../../src/components/ui/ToastProvider')
const { CurrentUserContext } = await import('../../src/hooks/useCurrentUser')
const { PrWatchPanel } = await import('../../src/mexerica/pr-watch/PrWatchPanel')
const { RestoreInstructions } =
  await import('../../src/mexerica/skill-approval/RestoreInstructions')
const { GmailReviewCard } = await import('../../src/mexerica/gmail-review/GmailReviewCard')
const { ModelSelector } = await import('../../src/components/agent/panel/ModelSelector')
const { useSessionConfig } = await import('../../src/components/agent/panel/useSessionConfig')
const { BriefPanel } = await import('../../src/mexerica/berga/BriefPanel')
const { queryClient } = await import('../../src/lib/query/client')
const { presetKey } = await import('../../src/mexerica/chat/presetChoices')
const { presetPreference } = await import('../../src/mexerica/chat/presetPreference')
const { t } = await import('../../src/i18n')

presetPreference.set(true)
localStorage.setItem(
  presetKey(userId, teamId, runtimeId),
  JSON.stringify([{ name: 'Project model', pick: { model: 'two' } }]),
)

function Picker() {
  const control = useSessionConfig({ sessionId, teamId, runtimeId }, false)

  return <ModelSelector control={control} disabled={false} inComposer />
}

function Frame({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section
      id={id}
      className="min-w-0 rounded-xl border border-line-control bg-surface-raised p-4"
    >
      <h2 className="mb-3 text-sm font-semibold">{title}</h2>
      {children}
    </section>
  )
}

createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={queryClient}>
    <CurrentUserContext.Provider
      value={{ id: userId, name: 'Tester', email: 'person@example.test', username: 'tester' }}
    >
      <ToastProvider>
        <main className="mx-auto grid max-w-6xl grid-cols-1 items-start gap-4 p-5 md:grid-cols-2">
          <Frame id="reviews" title={t('Review|pr')}>
            <PrWatchPanel {...{ sessionId, teamId }} />
          </Frame>
          <Frame id="brief" title="Berga">
            <BriefPanel {...{ teamId, userId }} onOpenSession={() => {}} />
          </Frame>
          <Frame id="skills" title={t('Skills')}>
            <RestoreInstructions
              teamId={teamId}
              name="sample"
              preview={{
                base: 3,
                current: 'Use the current instructions.',
                pending: false,
                versions: [
                  { revision: 2, text: 'Use the earlier instructions.', compatible: changed },
                ],
              }}
            />
          </Frame>
          <Frame id="mail" title="Gmail">
            <GmailReviewCard
              {...{ review }}
              more={0}
              moreAfter={false}
              busy={false}
              refusal={null}
              decide={(choice) => readouts.gmail.push(choice)}
            />
          </Frame>
          <Frame id="models" title={t('Select model')}>
            <Picker />
          </Frame>
        </main>
      </ToastProvider>
    </CurrentUserContext.Provider>
  </QueryClientProvider>,
)

const waitFor = async <T,>(find: () => T | undefined | null | false, description: string) => {
  for (let attempt = 0; attempt < 120; attempt++) {
    const found = find()

    if (found) return found
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  throw new Error(`Not found: ${description}`)
}
const check = (ok: unknown, message: string) => {
  if (!ok) throw new Error(message)
}
const button = (scope: string, label: string) =>
  waitFor(
    () =>
      [...document.querySelectorAll<HTMLButtonElement>(`${scope} button`)].find(
        (item) => item.textContent?.trim() === label && !item.disabled,
      ),
    label,
  )

Object.assign(window, {
  showModelProof: async () => {
    const chip = document.querySelector<HTMLButtonElement>('#models [aria-haspopup="dialog"]')!
    const confirmed = () =>
      [...document.querySelectorAll('[role="status"]')].some((item) =>
        item.textContent?.includes('Citrus Two'),
      )

    await waitFor(() => chip.getAttribute('aria-expanded') === 'false', 'closed selector')
    chip.scrollIntoView({ block: 'center' })
    chip.click()
    const next = await waitFor(
      () =>
        confirmed() ||
        [...document.querySelectorAll('button')].find(
          (item) => item.textContent?.trim() === t('Saved model settings'),
        ),
      'saved settings',
    )

    if (next !== true) next.click()
    await waitFor(confirmed, 'confirmed current model')
  },
  runProof: async () => {
    const link = await waitFor(
      () => document.querySelector<HTMLAnchorElement>('#reviews a'),
      'review link',
    )

    check(link.href === reviewUrl && link.target === '_blank', 'Incorrect review target')
    check(
      document.querySelectorAll('#reviews a').length === 1,
      'Incorrect link on mismatched project',
    )
    link.click()
    check(!readouts.watch.length, 'Opening a review changed its watch')
    check(
      Boolean(document.querySelector('#reviews [role="switch"]')) === changed,
      'Watch permission changed',
    )
    await waitFor(() => document.querySelector('#brief [role="switch"]'), 'brief loaded')
    check(
      document.querySelector('#brief')?.textContent?.includes('Day summary • fixture') === changed,
      'Wrong summary shown',
    )

    ;(await button('#skills', t('Version {number}', { number: '2' }))).click()
    await waitFor(
      () =>
        document.querySelector('#skills')?.textContent?.includes('Use the earlier instructions.'),
      'previous text',
    )
    if (changed) {
      ;(await button('#skills', t('Suggest version {n}', { n: '2' }))).click()
      await waitFor(() => readouts.restore.length === 1, 'restore proposal')
      check(
        JSON.stringify(readouts.restore[0]) === JSON.stringify([teamId, 'sample', 3, 2]),
        'Incorrect previous version',
      )
    } else {
      check(
        document
          .querySelector('#skills')
          ?.textContent?.includes(
            t('Other files have changed. You can only compare these instructions.'),
          ),
        'File changes should prevent restoring',
      )
      check(!readouts.restore.length, 'Unexpected proposal')
    }

    ;(await button('#mail', t('Edit'))).click()
    await waitFor(() => document.querySelector('#mail textarea'), 'email edit')
    const mail = document.querySelector('#mail')!

    check(
      mail.querySelector('bdi')?.getAttribute('dir') === 'ltr',
      'Address loses natural direction',
    )
    check(
      mail.textContent?.includes(
        changed ? t('Your request') : t('Source unknown. Check the address.'),
      ),
      'Address origin missing after edit',
    )
    check(!readouts.gmail.length, 'Editing sent email')

    const chip = await waitFor(
      () =>
        [...document.querySelectorAll<HTMLButtonElement>('#models button')].find(
          (item) => item.getAttribute('aria-haspopup') === 'dialog',
        ),
      'model selector',
    )

    chip.click()
    ;(await button('body', t('Saved model settings'))).click()
    const back = await button('body', t('Back'))
    const arrow = back.querySelector('svg')!

    check(
      getComputedStyle(arrow).scale === (locale === 'ur' ? '-1 1' : 'none'),
      'Model selector back arrow uses the wrong direction',
    )
    ;(await button('body', 'Project model')).click()
    ;(await button('body', t('Apply'))).click()
    await waitFor(
      () => readouts.model.includes('two') && chip.textContent?.includes('Citrus Two'),
      'model update',
    )
    check(document.documentElement.dir === (locale === 'ur' ? 'rtl' : 'ltr'), 'Incorrect direction')
    check(document.documentElement.classList.contains('light') === light, 'Incorrect theme')

    return {
      reviews: true,
      summary: true,
      instruction: true,
      recipient: true,
      preset: true,
      reviewUrl,
    }
  },
})
