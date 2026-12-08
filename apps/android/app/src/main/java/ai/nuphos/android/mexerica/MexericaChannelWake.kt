package ai.nuphos.android.mexerica

import ai.nuphos.android.data.AgentRuntime
import ai.nuphos.android.data.RuntimeDevice
import ai.nuphos.android.ui.chats.ChannelWake

/**
 * A post in a Bot's chat does not resume the Bot's paused computer on Android: the chat keeps the
 * offline strip and sends as before, until resuming is turned on here on purpose.
 */
internal object MexericaChannelWake {
    const val ENABLED = false

    fun pausedBox(presence: String?, owns: Boolean, runtimeId: String?, runtimes: List<AgentRuntime>?, devices: List<RuntimeDevice>?): RuntimeDevice? =
        if (ENABLED) ChannelWake.pausedBox(presence, owns, runtimeId, runtimes, devices) else null
}
