import { useId } from 'react'

import { defaultChatImageQuality } from '../../../shared/mexerica/chat-image-advanced'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'

import { chatImageQualityLabel } from './chatImageCopy'

import type { ChatImageQuality } from '../../../shared/mexerica/chat-image-advanced'

export function ChatImageQualitySelect({
  qualities,
  value,
  disabled,
  onChange,
}: {
  qualities: readonly ChatImageQuality[]
  value?: ChatImageQuality
  disabled: boolean
  onChange: (quality: ChatImageQuality) => void
}) {
  const id = useId()
  const selected =
    qualities.find((quality) => quality === value) ?? defaultChatImageQuality(qualities)

  if (!selected) return null

  return (
    <div className="space-y-1">
      <label htmlFor={id} className="text-[12.5px] text-secondary">
        {t('Quality')}
      </label>
      <AppSelect
        id={id}
        value={selected}
        options={qualities.map((quality) => ({
          value: quality,
          label: chatImageQualityLabel(quality),
        }))}
        disabled={disabled}
        onValueChange={(next) => {
          const quality = qualities.find((option) => option === next)

          if (quality) onChange(quality)
        }}
      />
    </div>
  )
}
