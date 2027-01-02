// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Boxes an agent manages on its own: machines on one of the team's instabox
// accounts (never the deployment's, never a person's computer). Creating one
// selects it for this conversation, so local_exec, local_cua and update_task
// can use it at once. The tools run under the conversation's permission mode.
import { tool } from 'ai'
import { z } from 'zod'

import { agentConversations, credentialSourceOf } from '@/lib/agent/db'
import { deviceAccessDeps, requireDeviceAccess } from '@/lib/agent/devices/box-access'
import { deleteBox } from '@/lib/agent/devices/box-delete'
import { boxState, createBox, pauseBox, resumeBox } from '@/lib/agent/devices/box-instabox'
import { resumeAdmitted } from '@/lib/agent/devices/box-start-admission'
import { isDevicePresent, waitForPresence } from '@/lib/agent/devices/presence'
import { getAgentDevice, listTeamBoxes } from '@/lib/agent/devices/store'
import { parseObjectId } from '@/lib/objectid'
import { announcedBoxProviders } from '@/mexerica/box-drivers/providers'
import {
  UPDATE_BOX_ACTIONS_HELP,
  assertBoxAction,
  assertInstaboxCreation,
  boxProviderField,
  boxToolDeps,
  confirmBoxAction,
  createDriverBox,
  isInstabox,
  isOriginBoxCall,
  listDriverBoxes,
  updateBox,
  updateBoxFields,
} from '@/mexerica/box-drivers/tools'
import { sandboxTools } from '@/mexerica/sandbox-run/tools'
import { teamByosBindings } from '@/models'
import { effectiveCredentialAccess } from '@/routes/agent/credential-access'

import { toolModuleFromAiSdkTools } from './ai-sdk-adapter'

import type { PreviewToolContext, PreviewToolModule } from '../preview-tool-context'
import type { AgentDevice } from '@/lib/agent/devices/store'
import type { BoxToolDeps } from '@/mexerica/box-drivers/tools'

/** A fresh machine joins in about 20 s; the tool waits a little longer than the backend does. */
const JOIN_WAIT_MS = 4 * 60_000

const label = z.string().min(1).describe('Short description of this step in the user’s language.')

/** The team's instabox accounts this conversation may use: all of them until it selects some. */
async function teamAccounts({ teamId, sessionId }: PreviewToolContext) {
  const [doc, conversation] = await Promise.all([
    teamByosBindings().findOne(
      { _id: parseObjectId(teamId, 'teamId') },
      { projection: { instaboxAccounts: 1 } },
    ),
    credentialSourceOf(sessionId),
  ])
  const access =
    conversation?.teamId === teamId ? await effectiveCredentialAccess(conversation) : undefined
  const selected = access?.instaboxAccountIds

  return (doc?.instaboxAccounts ?? [])
    .map((a) => ({ id: a.id.toHexString(), label: a.label }))
    .filter((a) => !selected || selected.includes(a.id))
}

async function view(device: AgentDevice) {
  const online = await isDevicePresent(device.userId, device.deviceId)

  return {
    deviceId: device.deviceId,
    label: device.label,
    instaboxAccountId: device.box?.accountId,
    state: await boxState(device, online),
    online,
  }
}

/** A Box on one of the team's instabox accounts that the caller may act on at `level`. */
async function requireAgentBox(
  ctx: PreviewToolContext,
  deviceId: string,
  level: 'manage' | 'owner',
) {
  const device = await requireDeviceAccess(ctx.userId, ctx.teamId, deviceId, level)

  const accountId = device.box?.accountId

  if (!accountId || !(await teamAccounts(ctx)).some((a) => a.id === accountId))
    throw new Error(
      'Only Boxes on an instabox account this conversation may use can be managed here.',
    )

  return device
}

async function selectBox(ctx: PreviewToolContext, deviceId: string) {
  // As if the user had picked it: a conversation without a selection yet gets one.
  const source = (await credentialSourceOf(ctx.sessionId))?.sessionId ?? ctx.sessionId

  await agentConversations().updateOne({ sessionId: source, teamId: ctx.teamId }, [
    {
      $set: {
        credentialAccess: { $ifNull: ['$credentialAccess', { updatedAt: '$$NOW' }] },
      },
    },
    {
      $set: {
        'credentialAccess.deviceIds': {
          $setUnion: [{ $ifNull: ['$credentialAccess.deviceIds', []] }, [deviceId]],
        },
      },
    },
  ])
}

export function boxToolModule(
  ctx: PreviewToolContext,
  options: Parameters<typeof toolModuleFromAiSdkTools>[1] = {},
  boxDeps: Partial<BoxToolDeps> = {},
): PreviewToolModule {
  return toolModuleFromAiSdkTools(
    {
      ...sandboxTools(ctx),
      list_boxes: tool({
        description:
          "List the team's instabox accounts and the Boxes (computers from Nuphos) on them that you may use, " +
          'with each one’s state. Use an account id with create_box and a deviceId with update_box, ' +
          'local_exec, local_cua or update_task. providers lists each provider and its actions; ' +
          'pass provider to list the machines of one other than instabox.',
        inputSchema: z.object({ label, provider: boxProviderField }).strict(),
        execute: async ({ provider }) => {
          if (provider && !isInstabox(provider))
            return listDriverBoxes(ctx, provider, boxToolDeps(boxDeps))
          const accounts = await teamAccounts(ctx)
          const ids = new Set(accounts.map((a) => a.id))
          const boxes = (await listTeamBoxes(ctx.teamId)).filter(
            (d) => d.box?.accountId && ids.has(d.box.accountId),
          )
          const usable = await Promise.all(
            boxes.map((d) =>
              requireDeviceAccess(ctx.userId, ctx.teamId, d.deviceId, 'use').then(view, () => null),
            ),
          )

          return {
            accounts,
            boxes: usable.filter((b) => b !== null),
            providers: announcedBoxProviders(true),
          }
        },
      }),
      create_box: tool({
        description:
          "Create a computer billed to the team's account. Defaults to instabox with desktop. " +
          'For other providers pass provider and accountId from list_boxes. The computer is selected for ' +
          'this conversation and its sub-agents: use local_exec, local_cua if a desktop is available, or move a ' +
          'sub-agent onto its agent with update_task runtimeId (from list_agent_runtimes). ' +
          'Waits until it has joined, usually under a minute. Needs a team administrator. ' +
          'Stop or delete it with update_box when the work is done.',
        inputSchema: z
          .object({
            label,
            accountId: z
              .string()
              .optional()
              .describe('From list_boxes; may be left out when the team has one account.'),
            name: z.string().trim().min(1).max(200).optional().describe('The Box’s name.'),
            size: z
              .enum(['small', 'medium', 'large'])
              .optional()
              .describe('Only for providers that support size.'),
            vcpus: z.number().int().min(1).optional().describe('The smallest size when left out.'),
            provider: boxProviderField,
          })
          .strict(),
        execute: async ({ accountId, name, vcpus, provider, size }) => {
          if (provider && !isInstabox(provider)) {
            if (vcpus !== undefined) throw new Error('vcpus is for instabox only.')
            const device = await createDriverBox(ctx, provider, boxToolDeps(boxDeps), {
              accountId,
              name,
              size,
            })

            await selectBox(ctx, device.deviceId)
            const joined = await waitForPresence(ctx.userId, device.deviceId, JOIN_WAIT_MS)

            return { ...device, joined }
          }
          if (size !== undefined) throw new Error('Pass vcpus for instabox.')
          const accounts = await teamAccounts(ctx)
          const account = accountId ?? (accounts.length === 1 ? accounts[0]?.id : undefined)

          if (!account || !accounts.some((a) => a.id === account))
            throw new Error(
              accounts.length === 0
                ? 'No instabox account is available here: a team administrator binds one under Settings → Connectors, and the conversation must not have deselected it.'
                : 'Pass an accountId from list_boxes: this conversation may use several instabox accounts.',
            )
          if ((await deviceAccessDeps.role(ctx.userId, ctx.teamId)) !== 'ADMINISTRATOR')
            throw new Error('Only a team administrator can create a Box.')
          await assertInstaboxCreation(
            ctx,
            { id: account, label: accounts.find((a) => a.id === account)?.label ?? account },
            vcpus,
            name ?? 'Agent Box',
            boxToolDeps(boxDeps),
          )
          const device = await createBox(ctx.userId, ctx.teamId, name ?? 'Agent Box', {
            vcpus,
            accountId: account,
          })

          await selectBox(ctx, device.deviceId)
          const joined = await waitForPresence(ctx.userId, device.deviceId, JOIN_WAIT_MS)

          return {
            // Re-read: the machine id is recorded once it was ordered.
            ...(await view((await getAgentDevice(device.userId, device.deviceId)) ?? device)),
            joined,
            ...(joined ? {} : { note: 'Not joined yet; check list_boxes again shortly.' }),
          }
        },
      }),
      update_box: tool({
        description:
          'Stop, start or delete a Box. Pass its provider for non-instabox computers. stop pauses the machine ' +
          '(its disk stays; a later local_exec or start wakes it); delete removes the machine, its ' +
          'disk and the computer from Mexerica, and cannot be undone. Delete needs the Box’s owner.' +
          UPDATE_BOX_ACTIONS_HELP,
        inputSchema: z
          .object({
            label,
            deviceId: z.string().min(1).describe('From list_boxes.'),
            ...updateBoxFields,
          })
          .strict(),
        execute: async (input) => {
          const { deviceId, action } = input

          if (!isOriginBoxCall(input))
            return updateBox(
              ctx,
              input,
              (level) => requireAgentBox(ctx, deviceId, level),
              boxToolDeps(boxDeps),
            )
          if (action === 'delete') assertBoxAction(ctx, action)
          const device = await requireAgentBox(
            ctx,
            deviceId,
            action === 'delete' ? 'owner' : 'manage',
          )
          const { userId } = device

          if (action === 'delete')
            await confirmBoxAction(
              ctx,
              'instabox',
              { action, deviceId, box: device.label },
              boxToolDeps(boxDeps),
            )

          if (action === 'stop') await pauseBox(userId, deviceId)
          if (action === 'start')
            await resumeAdmitted(deviceId, undefined, () => resumeBox(userId, deviceId))
          if (action !== 'delete') return { deviceId, action, done: true }
          const killed = await deleteBox(userId, deviceId)

          return { deviceId, action, done: true, ...(killed ? {} : { machineLeft: true }) }
        },
      }),
    },
    options,
  )
}
