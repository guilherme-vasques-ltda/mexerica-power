// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Hono } from 'hono'
import { z } from 'zod'

import {
  deviceAccess,
  deviceOwner,
  listAccessibleDevices,
  losingUse,
  memberAccess,
  requireBoxDeletion,
  requireDeviceAccess,
} from '@/lib/agent/devices/box-access'
import { requireBoxesAvailable } from '@/lib/agent/devices/box-instabox-client'
import { resumeAdmitted } from '@/lib/agent/devices/box-start-admission'
import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'
import { startIdleNotice } from '@/mexerica/box-idle/store'
import { boxListFlags } from '@/mexerica/box-team-account'
import { unsentOnComputer } from '@/mexerica/box-delete/unsent'

import { deviceView } from './device-view'
import { registerBoxIdleRoute } from './routes-devices-box-idle'
import { readTeamIdCandidate } from './team-scope'

import type { AgentDeviceRouteDependencies } from './routes-devices'
import type { AgentDevice } from '@/lib/agent/devices/store'
import type { AuthVariables } from '@/middleware/auth'

// Boxes: cloud machines made for the caller, listed and driven as their devices.

const deviceParam = z.object({ deviceId: z.string().trim().min(1).max(128) })
const boxAccessSchema = z.object({
  everyone: z.boolean(),
  userIds: z.array(z.string().trim().min(1).max(64)).max(500),
})
const boxCreateSchema = z.object({
  label: z.string().trim().min(1).max(200).optional(),
  teamId: z.string().trim().min(1).max(64).optional(),
  /** One of the sizes the Boxes section lists; the smallest when left out. */
  vcpus: z.number().int().min(1).max(1024).optional(),
  /** Whom it is shared with besides its creator and the admins; no one when left out. */
  access: boxAccessSchema.optional(),
  instaboxAccountId: z.string().trim().min(1).max(64).optional(),
})

/** Unnamed Boxes count up: "Computer 1", "Computer 2", … after the highest the caller has. */
export function nextBoxLabel(labels: string[]): string {
  const taken = labels
    .map((label) => /^Computer (\d+)$/u.exec(label)?.[1])
    .filter((n): n is string => n !== undefined)
    .map(Number)

  return `Computer ${String(Math.max(0, ...taken) + 1)}`
}

export function createAgentDeviceBoxRoutes(deps: AgentDeviceRouteDependencies) {
  const routes = new Hono<{ Variables: AuthVariables }>()
  const viewOrGone = async (device: AgentDevice, online?: boolean) => {
    const view = await deviceView(deps, device, 'manage', online)

    if (!view) throw new AppError(404, 'not_found', 'This computer no longer exists')

    return view
  }
  const requireBoxes = () => {
    if (!deps.box)
      throw new AppError(503, 'box_unavailable', 'Computers from Nuphos are off on this deployment')

    return deps.box
  }

  // The caller's own devices, online or not; a Box carries its machine's state.
  routes.get('/devices', async (c) => {
    const userId = c.get('userId')
    const teamId = readTeamIdCandidate(c)
    // Only devices the viewer may use are listed, so only they get metrics read or demanded.
    const devices = await listAccessibleDevices(userId, teamId, deps.access)
    const role = teamId ? await deps.access.role(userId, teamId) : null
    const demand = c.req.query('metrics') === 'true'
    // Only an app that shows the notice starts it (mexerica/box-idle).
    const showsIdle = c.req.query('idle') === 'true'

    return c.json({
      ...boxListFlags(deps.box?.available() ?? false),
      canCreateBox: role === 'ADMINISTRATOR',
      devices: (
        await Promise.all(
          devices.map(async (listed) => {
            const level = deviceAccess(listed, userId, teamId) ?? 'use'
            const device = showsIdle && level !== 'use' ? await startIdleNotice(listed) : listed
            const view = await deviceView(deps, device, level)

            return view
              ? {
                  ...view,
                  // The host reports under its transport owner, never the viewer.
                  ...(view.online
                    ? await deps.readMetrics(device.userId, device.deviceId, demand)
                    : { metrics: null, metricsStatus: 'offline', metricsReceivedAt: null }),
                  ...(await deps.ownComputer(
                    { ...device, managesBox: Boolean(device.box) },
                    userId,
                  )),
                  // A Box's displays besides its own, for the desktop's screen switcher.
                  ...(view.box && view.online
                    ? {
                        desktops: await deps.boxDesktops(
                          device.userId,
                          device.deviceId,
                          userId,
                          teamId,
                        ),
                      }
                    : {}),
                }
              : null
          }),
        )
      ).filter((view) => view !== null),
    })
  })

  // A Box: a cloud machine made for this user, joined with its own one-time token. With
  // `instaboxAccountId` it is on that team account, which instabox bills, not the deployment's.
  routes.post('/devices/boxes', zv('json', boxCreateSchema), async (c) => {
    const box = requireBoxes()

    requireBoxesAvailable(box.available())
    const { label, teamId: requestedTeamId, vcpus, access: requested } = c.req.valid('json')
    const teamId = readTeamIdCandidate(c, requestedTeamId)

    if (!teamId)
      throw new AppError(400, 'team_required', 'A computer from Nuphos is made in a team')
    if ((await deps.access.role(c.get('userId'), teamId)) !== 'ADMINISTRATOR')
      throw new AppError(
        403,
        'forbidden',
        'Only team administrators can create a computer from Nuphos',
      )
    // Stored with the Box itself, so a Box is never made without the access asked for.
    const shared = requested && memberAccess(await deps.teamMembers(teamId), requested)
    const device = await box.create(
      c.get('userId'),
      teamId,
      label ?? nextBoxLabel((await deps.listDevices(c.get('userId'))).map((d) => d.label)),
      { vcpus, shared, accountId: c.req.valid('json').instaboxAccountId },
    )

    return c.json(await viewOrGone(device), 201)
  })

  // Desktop 0.130 and older ask here for an instabox link to a Box's desktop, which instabox
  // no longer gives a workspace key (#4100). Whoever manages it now opens it through its host,
  // as the owner's computers open; these releases do that too once the device list offers it, and
  // come here only while the host is not connected, when there is nothing to show yet.
  routes.post('/devices/:deviceId/box/desktop', zv('param', deviceParam), async (c) => {
    await requireDeviceAccess(
      c.get('userId'),
      readTeamIdCandidate(c),
      c.req.valid('param').deviceId,
      'manage',
      deps.access,
    )
    throw new AppError(409, 'box_state', 'The computer is not connected yet')
  })

  // Rename any of the caller's own devices, a Box or a computer.
  routes.patch(
    '/devices/:deviceId',
    zv('param', deviceParam),
    zv('json', z.object({ label: z.string().trim().min(1).max(200) })),
    async (c) => {
      const { deviceId } = c.req.valid('param')
      const { label } = c.req.valid('json')

      const device = await requireDeviceAccess(
        c.get('userId'),
        readTeamIdCandidate(c),
        deviceId,
        'manage',
        deps.access,
      )

      if (!(await deps.renameDevice(device.userId, deviceId, label)))
        throw new AppError(404, 'not_found', `No device ${deviceId}`)

      return c.json({ ok: true })
    },
  )

  routes.post('/devices/:deviceId/box/pause', zv('param', deviceParam), async (c) => {
    const target = await requireDeviceAccess(
      c.get('userId'),
      readTeamIdCandidate(c),
      c.req.valid('param').deviceId,
      'manage',
      deps.access,
    )
    const device = await requireBoxes().pause(target.userId, target.deviceId)

    return c.json(await viewOrGone(device, false))
  })

  routes.post('/devices/:deviceId/box/resume', zv('param', deviceParam), async (c) => {
    const target = await requireDeviceAccess(
      c.get('userId'),
      readTeamIdCandidate(c),
      c.req.valid('param').deviceId,
      'manage',
      deps.access,
    )
    const box = requireBoxes()

    requireBoxesAvailable((box.reachable ?? box.available)())
    // On the caller's own authority: a routine's refused wake of the same Box is not theirs.
    const device = await resumeAdmitted(target.deviceId, undefined, () =>
      box.resume(target.userId, target.deviceId),
    )

    return c.json(await viewOrGone(device))
  })

  // Who may use a Box: its owner and managers decide. Whoever loses access has their open
  // terminal, CUA and chat streams on it closed; a one-shot exec already sent finishes.
  routes.put(
    '/devices/:deviceId/box/access',
    zv('param', deviceParam),
    zv('json', boxAccessSchema),
    async (c) => {
      const teamId = readTeamIdCandidate(c)
      const device = await requireDeviceAccess(
        c.get('userId'),
        teamId,
        c.req.valid('param').deviceId,
        'manage',
        deps.access,
      )
      const boxTeam = device.box?.teamId ?? ''
      const members = await deps.teamMembers(boxTeam)
      const access = memberAccess(members, c.req.valid('json'))
      const by = { actorUserId: c.get('userId'), via: 'box_access' as const }
      const memberIds = members.map((member) => member.id)
      const { userId, deviceId } = device

      if (!(await deps.setTeamUse(userId, deviceId, boxTeam, access, by, undefined, memberIds)))
        throw new AppError(404, 'device_not_found', 'Device is not available')
      // Those this change or an earlier one cut off, whom the computer has yet to confirm.
      const waiting = await deps.waitingRevocations(device, boxTeam)

      await deps.revokeStreams(
        device,
        losingUse(memberIds, device, boxTeam, access),
        boxTeam,
        waiting,
      )

      return c.json({ access })
    },
  )

  registerBoxIdleRoute(routes, deps)

  // Asked when someone is about to delete it, by whoever may: what would be lost, as counts.
  routes.get('/devices/:deviceId/box/unsent', zv('param', deviceParam), async (c) => {
    const actorId = c.get('userId')
    const teamId = readTeamIdCandidate(c)
    const box = await requireBoxDeletion(
      actorId,
      teamId,
      c.req.valid('param').deviceId,
      deps.access,
    )

    return c.json({
      unsent: teamId
        ? await unsentOnComputer(box, teamId, actorId)
        : { state: 'unknown', reason: 'failed' },
    })
  })

  routes.delete('/devices/:deviceId/box', zv('param', deviceParam), async (c) => {
    const { deviceId } = c.req.valid('param')
    const { userId } = await requireBoxDeletion(
      c.get('userId'),
      readTeamIdCandidate(c),
      deviceId,
      deps.access,
    )

    // A Box whose machine is still pausing throws here and stays usable, credential and all.
    const killed = await requireBoxes().delete(userId, deviceId)

    // Deleted either way; the owner hears when its machine may still run at the provider.
    return c.json({ ok: true, ...(killed ? {} : { machineLeft: true }) })
  })

  return routes
}
