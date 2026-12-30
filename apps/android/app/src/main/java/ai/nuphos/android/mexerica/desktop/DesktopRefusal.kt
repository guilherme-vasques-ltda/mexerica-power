package ai.nuphos.android.mexerica.desktop

import kotlinx.serialization.json.*
import okhttp3.Response

internal const val SCREEN_STOPPED = "mac_sharing_stopped"
internal const val SCREEN_RECORDING = "mac_screen_recording_required"
internal const val PILOT_RECORDING = "mac_pilot_screen_recording_required"
internal const val SCREEN_ACCESSIBILITY = "mac_accessibility_required"
internal const val SCREEN_UNAVAILABLE = "Desktop is not available to this account."

private val known = setOf(SCREEN_STOPPED, SCREEN_RECORDING, PILOT_RECORDING, SCREEN_ACCESSIBILITY)

/** The opening POST ends its diagnostic with a bracketed code. Never show the diagnostic. */
internal fun desktopRefusal(response: Response): String {
    if (response.code != 409) return SCREEN_UNAVAILABLE
    val message = runCatching {
        Json.parseToJsonElement(response.peekBody(4096).string()).jsonObject["error"]
            ?.jsonObject?.get("message")?.jsonPrimitive?.contentOrNull
    }.getOrNull()
    return known.firstOrNull { message?.endsWith(" [$it]") == true } ?: SCREEN_UNAVAILABLE
}

/** No body on a failed upgrade. Other statuses retain the existing reconnect policy. */
internal fun socketRefusal(response: Response?): String? {
    if (response?.code != 409) return null
    return response.header("x-mexerica-desktop-refusal")?.takeIf { it in known } ?: SCREEN_UNAVAILABLE
}
