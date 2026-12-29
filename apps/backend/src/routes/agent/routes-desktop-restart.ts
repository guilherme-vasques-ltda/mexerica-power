import { desktopWorkIsIdle } from '@/lib/agent/devices/desktop-restart'
import { getAgentDevice } from '@/lib/agent/devices/store'
import { AppError } from '@/lib/errors'

import { agent } from './router'

agent.get('/devices/:deviceId/desktop-restart', async (c) => {
  const userId = c.get('userId')
  const deviceId = c.req.param('deviceId')

  if (!(await getAgentDevice(userId, deviceId)))
    throw new AppError(404, 'not_found', 'Device not found')

  return c.json({ idle: await desktopWorkIsIdle(userId, deviceId) })
})
