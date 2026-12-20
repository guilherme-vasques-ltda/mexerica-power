import { api } from '../../api'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { deletedBoxIds } from './boxPresentation'

export { showReaderBlock } from '../../mexerica/vault-readers'

export const deleteBox = (name: string) => async (deviceId: string, teamId: string) => {
  deletedBoxIds.add(deviceId)
  const { machineLeft } = await api.boxDelete(deviceId, teamId).catch((error: unknown) => {
    deletedBoxIds.delete(deviceId)
    throw error
  })

  if (machineLeft)
    toast.info(
      t('{name} was deleted', { name }),
      t(
        "Its machine on instabox couldn't be stopped and may still be running. Check your team's instabox account.",
      ),
    )
}
