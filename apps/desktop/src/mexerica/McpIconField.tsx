import { useRef, useState } from 'react'

import { Button } from '../components/ui/button'
import { toast } from '../components/ui/toast'
import { t } from '../i18n'
import { CatalogLogo } from '../views/cloud/catalog-logo'
import { inputClasses } from '../views/settings/styles'

import { iconFileReason, iconLinkAllowed } from '../../shared/mexerica/mcp-icons'
import { rasterizeIcon, readFileAsDataUrl } from './mcp-icon-raster'
import { useMcpIcons } from './use-mcp-icons'

import type { McpIconChange } from '../../shared/mexerica/mcp-icons'

/** The icon a custom MCP connection shows on its card, or the plug. */
export function McpIcon({ image, size = 16 }: { image?: string | null; size?: number }) {
  return image ? (
    <img
      data-public-media=""
      src={image}
      alt=""
      width={size}
      height={size}
      className="rounded-[3px] object-contain"
    />
  ) : (
    <CatalogLogo provider="mcp" />
  )
}

/**
 * The optional icon of a custom MCP connection in its editor: a picked PNG, JPG or SVG file or an
 * https link, turned into a small PNG here. Hidden when the server cannot keep icons.
 */
export function McpIconField({
  teamId,
  serverId,
  change,
  onChange,
}: {
  teamId: string
  serverId?: string
  change: McpIconChange
  onChange: (change: McpIconChange) => void
}) {
  const icons = useMcpIcons(teamId)
  const fileInput = useRef<HTMLInputElement>(null)
  const [link, setLink] = useState('')
  const [busy, setBusy] = useState(false)

  if (!icons) return null
  const current = change ? change.image : serverId ? icons[serverId] : undefined

  const apply = async (read: () => Promise<string>) => {
    setBusy(true)
    try {
      onChange({ image: await rasterizeIcon(await read()) })
      setLink('')
    } catch {
      toast.error(t('Couldn’t use this image'), t('Use a PNG, JPG or SVG image up to 512 KB.'))
    } finally {
      setBusy(false)
    }
  }
  const pickFile = (file: File | undefined) => {
    if (!file) return
    const reason = iconFileReason(file)

    if (reason) {
      toast.error(t('Couldn’t use this image'), t('Use a PNG, JPG or SVG image up to 512 KB.'))

      return
    }
    void apply(() => readFileAsDataUrl(file))
  }
  const useLink = () => {
    if (!iconLinkAllowed(link)) {
      toast.error(t('Couldn’t use this image'), t('Paste an image link that starts with https://.'))

      return
    }
    void apply(() => window.api.mexericaFetchIconLink(link.trim()))
  }

  return (
    <fieldset>
      <legend className="mb-1.5 text-[12.5px] font-medium text-secondary">
        {t('Icon (optional)')}
      </legend>
      <div className="flex items-center gap-2">
        <span className="flex h-9 w-9 flex-none items-center justify-center rounded-md border border-line-control/55 bg-surface">
          <McpIcon image={current} size={24} />
        </span>
        <input
          ref={fileInput}
          type="file"
          accept=".png,.jpg,.jpeg,.svg,image/png,image/jpeg,image/svg+xml"
          className="hidden"
          onChange={(e) => {
            pickFile(e.target.files?.[0])
            e.target.value = ''
          }}
        />
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={busy}
          onClick={() => fileInput.current?.click()}
        >
          {t('Choose image')}
        </Button>
        {current && (
          <Button type="button" variant="ghost" size="sm" onClick={() => onChange({ image: null })}>
            {t('Remove icon')}
          </Button>
        )}
      </div>
      <div className="mt-2 flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <input
            value={link}
            onChange={(e) => setLink(e.target.value)}
            maxLength={2048}
            placeholder="https://example.com/icon.png"
            aria-label={t('Image link')}
            className={inputClasses}
          />
        </div>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={busy || link.trim() === ''}
          onClick={useLink}
        >
          {t('Use link')}
        </Button>
      </div>
      <p className="mt-1.5 text-[12px] text-tertiary">
        {t('PNG, JPG or SVG up to 512 KB. Without an icon, the card shows the plug.')}
      </p>
    </fieldset>
  )
}
