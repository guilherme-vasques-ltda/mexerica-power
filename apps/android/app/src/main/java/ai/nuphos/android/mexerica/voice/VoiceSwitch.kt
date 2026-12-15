package ai.nuphos.android.mexerica.voice

import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.model.PermissionMode
import ai.nuphos.android.session.ChatSession
import androidx.compose.runtime.mutableStateMapOf
import kotlinx.coroutines.CancellationException

/**
 * The Full Access selector of a conversation whose switch a live call suspended. Two states are kept
 * apart: the mode in effect stays in [ChatSession.permissionMode], read from `bypass` alone, and is
 * the only one a send or a new conversation ever uses; what is here only draws the selector as on,
 * so that it can be turned off for real.
 */
object VoiceSwitch {
    /** What the server last said suspends each conversation's switch. Never sent anywhere. */
    private val held = mutableStateMapOf<String, VoiceSuspension>()

    fun suspension(sessionId: String): VoiceSuspension? = held[sessionId]

    internal fun note(sessionId: String, suspension: VoiceSuspension?) {
        if (suspension == null) held.remove(sessionId) else held[sessionId] = suspension
    }

    /** The mode the selector draws: on while suspended, else the one in effect. */
    fun shown(session: ChatSession): PermissionMode =
        if (held[session.sessionId] != null) PermissionMode.Bypass else session.permissionMode

    /**
     * A pick in the selector. While suspended the mode in effect is already automatic, so the session
     * would send nothing: the write that turns the stored switch off goes from here. Picking Full
     * Access then changes nothing, as it is already on and nothing here can lift the suspension.
     */
    suspend fun choose(
        session: ChatSession,
        mode: PermissionMode,
        token: String?,
        write: suspend (String, String, Boolean) -> Unit = AgentChatApi::setBypass,
    ) {
        if (held[session.sessionId] == null) return session.updatePermissionMode(mode)
        if (mode != PermissionMode.Auto || token == null || !session.canManage) return
        try {
            write(token, session.sessionId, false)
            held.remove(session.sessionId)
            session.updatePermissionMode(PermissionMode.Auto)
        } catch (e: CancellationException) { throw e } catch (_: Exception) {
            // Still on at the server, so it stays drawn on.
        }
    }
}
