import { useBotRuntimeCard } from '../../components/channels/BotImportRuntime'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { locale, t } from '../../i18n'
import { ModalBody, ModalFooter } from '../dialog/ModalLayout'
import { MexeriquinhaImage } from '../MexeriquinhaImage'
import { mexeriquinhaArt } from '../mexeriquinhas'
import { ReadFailed } from '../whatsapp/ReadFailed'

import { isNewer, providerName } from './contract'
import { InstalledRoutineChecks } from './InstalledRoutineChecks'
import { Requirements } from './Requirements'
import { packageText } from './texts'
import { useAddPackage } from './use-add-package'
import {
  packageRoutineReview,
  useInstalledPackages,
  useRoutineReviewOffer,
  useUpdateBotPackage,
} from './use-bot-packages'

import type { BotPackageCard, PackageItem } from './contract'
import type { ReactNode } from 'react'

function Part({
  title,
  count,
  children,
  open,
}: {
  title: string
  count?: number
  children: ReactNode
  open?: boolean
}) {
  return (
    <details className="p-3" open={open}>
      <summary className="cursor-pointer font-medium">
        {title}
        {count !== undefined && <span className="text-tertiary"> · {count}</span>}
      </summary>
      <div className="mt-2 space-y-2 text-secondary">{children}</div>
    </details>
  )
}

function Lines({ lines }: { lines: string[] }) {
  return (
    <ul className="list-disc space-y-1 ps-5">
      {lines.map((line) => (
        <li key={line} dir="auto">
          {line}
        </li>
      ))}
    </ul>
  )
}

function RoutineLines({ routines }: { routines: BotPackageCard['routines'] }) {
  const format = new Intl.ListFormat(locale)

  return (
    <ul className="list-disc space-y-1 ps-5">
      {routines.map(({ key, name, connections }) => (
        <li key={key} dir="auto">
          {name}
          {connections && (
            <p className="text-xs">
              {connections.length
                ? t('When you turn it on, it can use: {connections}.', {
                    connections: format.format(connections.map(providerName)),
                  })
                : t('When you turn it on, it uses no connections.')}
            </p>
          )}
        </li>
      ))}
    </ul>
  )
}

function Items({ items, prefix = '' }: { items: PackageItem[]; prefix?: string }) {
  return (
    <ul className="space-y-1">
      {items.map((item) => (
        <li key={item.key}>
          <span className="font-medium text-primary" dir="ltr">
            {prefix}
            {item.key}
          </span>
          : {item.description}
        </li>
      ))}
    </ul>
  )
}

/** Everything a package brings and needs, shown before anything is installed. */
export function BotPackageDialog({
  teamId,
  card,
  onClose,
  onOpen,
  onNavigate,
}: {
  teamId: string
  card: BotPackageCard
  onClose: () => void
  onOpen: (sessionId: string) => void
  onNavigate: () => void
}) {
  const runtime = useBotRuntimeCard(teamId)
  const installations = useInstalledPackages(teamId)
  const installed = installations.data?.filter((bot) => bot.packageId === card.id) ?? []
  const reviewEnabled = packageRoutineReview.use()
  const routineReviewOffered = useRoutineReviewOffer()
  const review = reviewEnabled && routineReviewOffered && card.routines.length > 0
  const update = useUpdateBotPackage(teamId)
  const { add, busy, error } = useAddPackage(teamId, card, (chatId) => {
    onOpen(chatId)
    onClose()
  })
  const idle = installed.length > 0 ? packageText.addAnother() : packageText.add()

  const download = () =>
    window.api
      .mexericaBotPackageSave(card.id)
      .then((saved) => saved && toast.success(packageText.downloaded()))
      .catch(() => toast.error(packageText.downloadFailed()))

  return (
    <Modal
      open
      title={packageText.title()}
      width={520}
      focusFirstControl={false}
      footer={
        <ModalFooter
          status={
            error && (
              <span role="alert" className="text-status-danger">
                {error}
              </span>
            )
          }
        >
          <Button size="sm" variant="ghost" disabled={busy} onClick={onClose}>
            {packageText.cancel()}
          </Button>
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => void download()}>
            {packageText.download()}
          </Button>
          <Button
            size="sm"
            variant="primary"
            disabled={busy || runtime.blocked}
            onClick={() => void add()}
          >
            {busy ? packageText.adding() : idle}
          </Button>
        </ModalFooter>
      }
      onClose={() => {
        if (!busy) onClose()
      }}
    >
      <ModalBody className="space-y-4">
        <div className="flex items-start gap-3">
          <MexeriquinhaImage
            art={mexeriquinhaArt(card.id, card.role)}
            state="livre"
            blinkOnHover
            size={56}
            className="size-14 shrink-0 object-contain"
          />
          <div className="min-w-0 space-y-1">
            <h3 className="text-lg font-semibold">{card.name}</h3>
            <p className="text-xs text-tertiary">{packageText.by(card.author, card.version)}</p>
            <p dir="auto" className="text-secondary">
              {card.summary}
            </p>
          </div>
        </div>
        {runtime.card}
        {review && installations.isPending && (
          <p className="text-xs text-tertiary">{t('Loading…')}</p>
        )}
        {review && installations.isError && (
          <ReadFailed
            text={t('Could not check routines')}
            onRetry={() => void installations.refetch()}
          />
        )}
        {installed.length > 0 && (
          <section className="space-y-2" aria-label={packageText.have()}>
            <h4 className="font-medium">{packageText.have()}</h4>
            <ul className="space-y-2">
              {installed.map((bot) => (
                <li
                  key={bot.botId}
                  className={review ? 'space-y-2 border-t border-line-control py-2' : undefined}
                >
                  <div className="flex items-center justify-between gap-3">
                    <bdi className="min-w-0 truncate">{bot.name || card.name}</bdi>
                    {isNewer(card.version, bot.version) ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        aria-label={packageText.updateNamed(bot.name || card.name)}
                        disabled={update.isPending || busy}
                        onClick={() => update.mutate({ bot: bot.botId, packageId: card.id })}
                      >
                        {update.isPending ? packageText.updating() : packageText.update()}
                      </Button>
                    ) : (
                      <span className="text-xs text-tertiary">{packageText.upToDate()}</span>
                    )}
                  </div>
                  {review && (
                    <InstalledRoutineChecks
                      teamId={teamId}
                      bot={bot.botId}
                      names={card.routines}
                      onNavigate={onNavigate}
                    />
                  )}
                </li>
              ))}
            </ul>
            <p className="text-xs text-tertiary">{packageText.updateHint()}</p>
          </section>
        )}
        <div className="divide-y divide-line-control rounded-xl border border-line-control">
          <Part title={packageText.does()}>
            <Lines lines={card.highlights} />
          </Part>
          <Part title={packageText.examples()}>
            <Lines lines={card.examples} />
          </Part>
          <Part title={packageText.skills()} count={card.skills.length}>
            <Items items={card.skills} />
          </Part>
          <Part title={packageText.commands()} count={card.commands.length}>
            <Items items={card.commands} prefix="/" />
          </Part>
          <Part title={packageText.notes()} count={card.memories.length}>
            <p className="text-xs">{packageText.notesHint()}</p>
            <Lines lines={card.memories} />
          </Part>
          {card.routines.length > 0 && (
            <Part
              title={packageText.routines()}
              count={card.routines.length}
              open={card.routines.some((routine) => routine.connections !== undefined) || undefined}
            >
              <p className="text-xs">{packageText.routinesOff()}</p>
              {card.routines.some((routine) => routine.connections !== undefined) && (
                <p className="text-xs">
                  {t('These routines run only with Claude Code on a compatible server.')}
                </p>
              )}
              <RoutineLines routines={card.routines} />
            </Part>
          )}
          <Part title={packageText.instructions()}>
            <p dir="auto" className="whitespace-pre-wrap text-xs">
              {card.instructions}
            </p>
          </Part>
        </div>
        {card.requirements.length > 0 && (
          <section className="space-y-3" aria-label={packageText.connections()}>
            <div className="space-y-1">
              <h4 className="font-medium">{packageText.connections()}</h4>
              <p className="text-xs text-secondary">{packageText.ownConnections()}</p>
              {card.requirements.some((item) => item.required) && (
                <p className="text-xs text-secondary">{packageText.requiredMissing()}</p>
              )}
            </div>
            <Requirements teamId={teamId} rows={card.requirements} />
          </section>
        )}
      </ModalBody>
    </Modal>
  )
}
