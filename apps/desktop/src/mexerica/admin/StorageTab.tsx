import { BotDataSection } from '../bot-data/BotDataSection'
import { MexericaUsage } from '../files/MexericaUsage'
import { useStorageCapabilities } from '../files/use-bot-files'

/** Files on the server and databases on this computer, each with its own total. */
export function StorageTab() {
  const { quota } = useStorageCapabilities()

  return (
    <div className="space-y-5">
      {quota && <MexericaUsage />}
      <BotDataSection />
    </div>
  )
}
