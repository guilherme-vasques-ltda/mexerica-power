// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint max-lines: ["error", 305] -- The engine card's channel (MEP-1078) sits with the others. */
import { randomBytes } from 'node:crypto'

import { credentialServices } from '../../../../../../brand/credential-services.ts'
import { CROP_TTL_MS, keyPromptSource } from '../../../../../../packages/skyberga/src/v1.3.ts'

import { settingsView, shortcutAllowed, systemApps } from './settings-native.ts'
import { jevKeyAccount } from './decision-http.ts'
import { geminiBase, testTypeSafeConnection } from './decision-providers.ts'
import { settingsProbes } from './settings-probes.ts'
import { frameOf } from './ipc.ts'
import {
  CROP_SCHEME,
  SETTINGS_IPC,
  canEnableReuse,
  isCropRef,
  isCropUrl,
  isFocusTarget,
  isProtectedApp,
  isSettingsPatch,
  reuseFields,
  selectedOpenRouterModel,
  wantsReuse,
} from './settings-wire.ts'

import type { JevKeyStatus } from '../../../../../../packages/skyberga/src/v1.3.ts'
import type { SettingsOptions as Options } from './settings-native.ts'
import type { SessionOwner } from './session-controller.ts'
import type { FocusTarget } from './settings-wire.ts'
import type { IpcMain, IpcMainInvokeEvent, WebContents, WebFrameMain } from 'electron'

type Owner = SessionOwner
type Preview = {
  ref: string
  user: Owner
  sender: WebContents
  frame: WebFrameMain
  expiresAt: number
}
const same = (a: Owner, b: Owner | null) =>
  b !== null &&
  a.userId === b.userId &&
  a.deviceId === b.deviceId &&
  a.conversationId === b.conversationId

/** Use the same credential service as PROVIDER_KEYCHAIN_SERVICE. No config file stores the key. */
export function skybergaProviderKeychain<T extends Options['keychain']>(
  keychainFor: (service: string) => T,
) {
  return keychainFor(credentialServices.provider)
}

export const SKYBERGA_CROP_PROTOCOL = {
  scheme: CROP_SCHEME,
  privileges: { standard: true, secure: true },
}

/** Register the crop scheme on the HUD's session. Register the scheme privileges before app ready. */
export function registerSkybergaSettingsIpc(
  ipc: Pick<IpcMain, 'handle' | 'removeHandler'>,
  options: Options,
) {
  const now = options.now ?? Date.now
  const mandatoryApps = [
    ...new Map(
      [...(options.mandatoryApps ?? []), ...systemApps].map((app) => [
        app.bundleId.toLowerCase(),
        structuredClone(app),
      ]),
    ).values(),
  ]

  if (!mandatoryApps.every(isProtectedApp)) throw new TypeError('Invalid mandatory Skyberga apps')
  const mandatory = new Set(mandatoryApps.map(({ bundleId }) => bundleId.toLowerCase()))
  const previews = new Map<string, Preview>()
  const channels: string[] = []
  const probes = settingsProbes(options)
  let prompting = false
  let disposed = false

  const owner = (sender: WebContents, frame: WebFrameMain | null) =>
    disposed ? null : frameOf(sender, frame, options.trusted(sender))

  const state = (user: Owner) => settingsView(options, user, mandatoryApps, mandatory)

  function handle(
    channel: string,
    length: number | null,
    reply: (user: Owner, event: IpcMainInvokeEvent, payload: unknown) => unknown,
  ) {
    channels.push(channel)
    ipc.handle(channel, async (event, ...args: unknown[]) => {
      try {
        const user = owner(event.sender, event.senderFrame)

        if (!user || (length !== null && args.length !== length)) return null
        const result = await reply(user, event, length === null ? args : args[0])

        return same(user, owner(event.sender, event.senderFrame)) ? result : null
      } catch {
        return null
      }
    })
  }
  handle(SETTINGS_IPC.load, 0, (user) => state(user))
  handle(SETTINGS_IPC.engine, 0, () => options.engine?.() ?? null)
  handle(SETTINGS_IPC.update, 1, async (user, event, patch) => {
    if (
      !isSettingsPatch(patch) ||
      (options.manageByok &&
        ((patch.source && patch.source !== 'byok') ||
          patch.openrouterModel ||
          wantsReuse(patch))) ||
      Object.values(patch.shortcuts ?? {}).some((combo) => !shortcutAllowed(combo))
    )
      return null
    if (options.manageByok && patch.consent === true) {
      const hasKey = await options.keychain.get(jevKeyAccount('byok')).catch(() => null)

      if (!hasKey || !same(user, owner(event.sender, event.senderFrame))) return null
    }
    let status: JevKeyStatus | undefined

    if (wantsReuse(patch)) {
      const since = probes.epoch()
      const values = await options.load(user)

      status = await options.credentials?.status()
      if (
        since !== probes.epoch() ||
        !same(user, owner(event.sender, event.senderFrame)) ||
        !canEnableReuse(values.decision, patch, status)
      )
        return null
    }
    if (
      patch.enabled === false ||
      patch.consent === false ||
      patch.source !== undefined ||
      patch.openrouterModel !== undefined ||
      reuseFields.some((field) => patch[field] !== undefined)
    )
      probes.invalidate()
    const userApps = patch.userApps?.filter((app) => !mandatory.has(app.bundleId.toLowerCase()))
    const protectedApps = userApps?.map(({ bundleId }) => bundleId)

    if (protectedApps) options.controller.pointProtectionChanged(protectedApps)
    try {
      await options.update(user, { ...patch, ...(userApps ? { userApps } : {}) }, status)
    } finally {
      // Covers captures requested while the settings write was pending.
      if (protectedApps) options.controller.pointProtectionChanged(protectedApps)
    }

    return state(user)
  })
  handle(SETTINGS_IPC.pickApp, 0, async () => {
    const result = await options.pickApp()

    return isProtectedApp(result) ? result : null
  })
  handle(SETTINGS_IPC.openKeyPrompt, null, async (user, event, args) => {
    const source = keyPromptSource(args)

    if (!source || (options.manageByok && source !== 'byok')) return null
    if (prompting) return { saved: false, settings: await state(user) }
    prompting = true
    try {
      if (options.manageByok) {
        const saved = await options.manageByok(
          async () => {
            probes.invalidate()
            await options.update(user, { source: 'byok', consent: false })
          },
          () => same(user, owner(event.sender, event.senderFrame)),
          event.sender,
        )

        return { saved, settings: await state(user) }
      }
      const values = await options.load(user)
      const current = () => same(user, owner(event.sender, event.senderFrame))
      const saved = await options.openCredential(event.sender, {
        slot: source,
        current,
        async test(key, signal) {
          const result = await testTypeSafeConnection(key, fetch, source, {
            geminiBase: geminiBase(),
            openrouterModel: selectedOpenRouterModel(values),
            signal,
          })

          return result.ok
        },
        async save(key, valid) {
          if (!valid()) return false
          await probes.save(jevKeyAccount(source), key)

          return true
        },
      })

      return { saved, settings: await state(user) }
    } finally {
      prompting = false
    }
  })
  handle(SETTINGS_IPC.testConnection, 1, (user, event, source) =>
    options.manageByok && source !== 'byok'
      ? null
      : probes.test(user, source, () => same(user, owner(event.sender, event.senderFrame))),
  )
  handle(SETTINGS_IPC.crop, 1, (user, event, ref) => {
    if (!isCropRef(ref) || !event.senderFrame) return null
    const snapshot = options.controller.snapshot(user)
    const capturedAt =
      snapshot?.state === 'confirming_crop' && ref === snapshot.selection.cropPreviewRef
        ? snapshot.selection.createdAt
        : snapshot?.pins?.find(({ cropRef }) => cropRef === ref)?.capturedAt

    if (capturedAt === undefined) return null
    const expiresAt = capturedAt + CROP_TTL_MS

    if (now() >= expiresAt) return null
    const bytes = options.controller.readCropPreview(user, ref)

    if (!bytes) return null
    bytes.fill(0)
    for (const [url, item] of previews) {
      if (item.frame === event.senderFrame && item.ref === ref && now() < item.expiresAt) return url
    }
    if (previews.size >= 32) return null
    const url = `${CROP_SCHEME}://preview/${randomBytes(32).toString('hex')}`
    const entry = { ref, user, sender: event.sender, frame: event.senderFrame, expiresAt }

    previews.set(url, entry)

    return url
  })
  const off = options.controller.subscribe((snapshot) => {
    for (const [url, item] of previews) {
      const single =
        snapshot.state === 'confirming_crop' && snapshot.selection.cropPreviewRef === item.ref

      if (!single && !snapshot.pins?.some(({ cropRef }) => cropRef === item.ref))
        previews.delete(url)
    }
  })

  options.protocol.handle(CROP_SCHEME, (request) => {
    const item = isCropUrl(request.url) ? previews.get(request.url) : undefined

    if (
      request.method !== 'GET' ||
      !item ||
      now() >= item.expiresAt ||
      !same(item.user, owner(item.sender, item.frame))
    ) {
      previews.delete(request.url)

      return new Response(null, { status: 404 })
    }
    const bytes = options.controller.readCropPreview(item.user, item.ref)

    if (!bytes) {
      previews.delete(request.url)

      return new Response(null, { status: 404 })
    }
    const response = new Response(Uint8Array.from(bytes), {
      headers: {
        'cache-control': 'no-store',
        'content-type': 'image/png',
        'x-content-type-options': 'nosniff',
      },
    })

    bytes.fill(0)

    return response
  })

  return {
    requestFocus(sender: WebContents, target: FocusTarget) {
      if (sender.isDestroyed() || !isFocusTarget(target)) return
      const frame = sender.mainFrame

      if (owner(sender, frame)) frame.send(SETTINGS_IPC.focus, target)
    },
    dispose() {
      disposed = true
      probes.invalidate()
      off()
      previews.clear()
      options.protocol.unhandle(CROP_SCHEME)
      for (const channel of channels) ipc.removeHandler(channel)
    },
  }
}

export { pickMacProtectedApp } from './settings-native.ts'
