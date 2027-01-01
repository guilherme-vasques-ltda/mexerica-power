import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { locale, t } from '../../i18n'
import { BotMotion, ImagePlaceholder } from '../chat/BotMotion'
import { PrivateMedia } from '../broadcast-mode/PrivateMedia'
import { PocketActions } from '../pocket/Pocket'
import { PocketCard } from '../pocket/PocketCard'
import { PocketFacts } from '../pocket/PocketFacts'
import { PocketLine } from '../pocket/PocketLine'
import { PocketMore } from '../pocket/PocketMore'
import { useMediaUrl } from '../whatsapp/use-media'

import { imageOrderId } from './contract'
import { useImageDecision, useImageOffer, useImageOrder } from './use-images'

import type { ImageOrder } from './contract'

const SIZE = {
  square: () => t('Square|image'),
  landscape: () => t('Landscape|image'),
  portrait: () => t('Portrait|image'),
}

const cost = (usd: number) =>
  new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 4,
  }).format(usd)

function title(order: ImageOrder): string {
  switch (order.state) {
    case 'waiting':
      return t('Create this image?')
    case 'sending':
    case 'running':
      return t('Creating the image…')
    case 'ready':
      return t('Image ready')
    case 'uncertain':
      return t('We don’t know if this image was created')
    case 'failed':
      return t('Image not delivered')
    case 'canceled':
      return t('Image canceled')
    case 'expired':
      return t('This card expired')
  }
}

/** How a request that is over reads as one line; nothing while it waits or works. */
function endOf(state: ImageOrder['state']) {
  switch (state) {
    case 'ready':
      return 'done'
    case 'failed':
    case 'canceled':
      return 'refused'
    case 'uncertain':
    case 'expired':
      return 'over'
    case 'waiting':
    case 'sending':
    case 'running':
      return undefined
  }
}

function why(problem: string | undefined): string {
  const said: Record<string, string> = {
    revoked: t('The key or this Bot’s permission was removed.'),
    key_refused: t('fal.ai did not accept your key. Check it in Settings > Image creation.'),
    refused: t('fal.ai refused this request. Check your credit and the key’s access there.'),
    unreachable: t('Could not reach fal.ai.'),
    blocked: t('fal.ai’s safety check held this image back. Ask for a different text.'),
    bad_file: t('What fal.ai sent back could not be used as an image.'),
    no_space: t('There is no room for the image in the Bot’s files.'),
  }

  return said[problem ?? ''] ?? t('Something went wrong')
}

/** What happened, in words; a charge that may have been made is always said. */
function outcome(order: ImageOrder): string | null {
  const charged = order.mayHaveCharged
    ? t('fal.ai may have charged you for it.')
    : t('Nothing was charged.')

  switch (order.state) {
    case 'uncertain':
      return t(
        'The answer from fal.ai was lost, so it may have created the image and charged you. We never send it again on our own. Check your usage on fal.ai before you ask for another.',
      )
    case 'failed':
      return `${why(order.problem)} ${charged}`
    case 'canceled':
      if (order.problem === 'replaced')
        return t('A newer request from this Bot took its place. Nothing was sent.')

      return order.mayHaveCharged
        ? t('Canceling does not guarantee a refund: fal.ai may still charge you.')
        : t('Nothing was sent to fal.ai.')
    case 'expired':
      return t('Nothing was sent to fal.ai.')
    case 'waiting':
    case 'sending':
    case 'running':
    case 'ready':
      return null
  }
}

function ImageArea({ order, url }: { order: ImageOrder; url?: string }) {
  return (
    <div
      className="w-full max-w-md overflow-hidden rounded-lg border border-main bg-surface-sunken"
      style={{ aspectRatio: `${order.width} / ${order.height}`, maxHeight: '24rem' }}
    >
      {url ? (
        <PrivateMedia itemKey={order.file?.id ?? url} className="block h-full w-full">
          <img src={url} alt={order.prompt} className="h-full w-full object-contain" />
        </PrivateMedia>
      ) : (
        <ImagePlaceholder />
      )}
    </div>
  )
}

/** The finished image, read from the Bot's private files, never from fal.ai. */
function ReadyImage({ order, file }: { order: ImageOrder; file: NonNullable<ImageOrder['file']> }) {
  const { shown, retry } = useMediaUrl(order.teamId, order.botId, file.id, file.type, true)
  const download = () =>
    window.api
      .mexericaBotStorageDownload(order.teamId, order.botId, file.id, file.name)
      .catch((err: unknown) =>
        toast.apiError(t('Could not download the image'), err, {
          safeDescription: () => t('Something went wrong'),
        }),
      )

  if (shown.state === 'failed' || shown.state === 'too_big')
    return (
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-[12.5px] text-secondary">
          {t('Could not show the image. It may have been deleted from the Bot’s files.')}
        </p>
        <Button size="xs" variant="secondary" onClick={retry}>
          {t('Try again')}
        </Button>
      </div>
    )

  return (
    <>
      <ImageArea order={order} url={shown.state === 'ready' ? shown.url : undefined} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[12px] text-tertiary">{t('Kept in the Bot’s files.')}</p>
        <Button size="sm" variant="secondary" onClick={() => void download()}>
          {t('Download')}
        </Button>
      </div>
    </>
  )
}

/** Exactly what would go to fal.ai and the most it costs. Only the person's own yes sends it. */
export function ImageOrderCard({
  userId,
  model,
  order,
}: {
  userId: string
  model: string
  order: ImageOrder
}) {
  const decision = useImageDecision(userId, order)
  const said = outcome(order)
  const working = order.state === 'sending' || order.state === 'running'
  const terms = (
    <div className="flex flex-col gap-2">
      <p
        dir="auto"
        className="max-h-48 overflow-y-auto whitespace-pre-wrap break-words text-[13px] text-main"
      >
        {order.prompt}
      </p>
      <PocketFacts
        facts={[
          [t('Size'), `${SIZE[order.size]()} · ${String(order.width)} × ${String(order.height)}`],
          [t('Model'), model],
          [
            t('Maximum cost'),
            t('{cost}, on your fal.ai account', { cost: cost(order.maxCostUsd) }),
          ],
        ]}
      />
    </div>
  )

  const end = endOf(order.state)

  if (end)
    return (
      <section aria-label={title(order)} className="flex flex-col gap-1.5">
        <PocketLine end={end} role="status">
          <span className="text-main">{title(order)}</span>
          {said && <> · {said}</>}
          {order.state === 'ready' && (
            <span className="ms-1.5 inline-block align-middle">
              <BotMotion state="ready" />
            </span>
          )}
        </PocketLine>
        {order.state === 'ready' && order.file && <ReadyImage order={order} file={order.file} />}
        <PocketMore>{terms}</PocketMore>
      </section>
    )

  return (
    <PocketCard
      title={
        <span role="status" className="flex items-center gap-2">
          <BotMotion state={working ? 'generating' : 'asking'} />
          {title(order)}
        </span>
      }
      note={
        working
          ? t('Canceling does not guarantee a refund: fal.ai may still charge you.')
          : t(
              'When you confirm, this text goes to fal.ai. Image links there are public by default: we ask for a restricted link, deleted after 1 hour, and keep the image in the Bot’s files.',
            )
      }
    >
      {working ? (
        <>
          <ImageArea order={order} />
          <PocketMore>{terms}</PocketMore>
        </>
      ) : (
        terms
      )}
      <PocketActions>
        {order.state === 'waiting' && (
          <Button
            size="sm"
            disabled={decision.isPending}
            onClick={() => decision.mutate('confirm')}
          >
            {t('Create image')}
          </Button>
        )}
        <Button
          variant="ghost"
          size="sm"
          disabled={decision.isPending}
          onClick={() => decision.mutate('cancel')}
        >
          {t('Cancel')}
        </Button>
      </PocketActions>
    </PocketCard>
  )
}

/** The card an image part draws, once the server announces images and returns this request. */
export function ImageOrderToolPart({ part }: { part: { toolName: string; input?: unknown } }) {
  const id = imageOrderId(part)
  const userId = useCurrentUser()?.id ?? ''
  const offer = useImageOffer(id ? userId : '')
  const { data: order, isError, refetch } = useImageOrder(userId, id ?? '', Boolean(id && offer))

  if (!id || !offer) return null
  if (order) return <ImageOrderCard userId={userId} model={offer.model} order={order} />
  if (!isError) return null

  return (
    <div className="flex items-center gap-3">
      <p className="text-[12.5px] text-error">{t('Could not load this image request.')}</p>
      <Button size="xs" variant="secondary" onClick={() => void refetch()}>
        {t('Try again')}
      </Button>
    </div>
  )
}
