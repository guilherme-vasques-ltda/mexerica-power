// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android.mexerica.notifications

import android.content.SharedPreferences
import ai.nuphos.android.notifications.PUSH_REGISTRATION_BUNDLE_ID
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.put

/** Per-phone "Notify when a reply is ready": on by default, off means only what needs the person. */
object MexericaPushPreferences {
    const val FILE = "push_binding"
    const val NOTIFY_ON_COMPLETION = "notify_on_completion"
    const val SUPPORTS_NOTIFY_ON_COMPLETION = "supports_notify_on_completion"
    const val NOTIFY_ON_COMPLETION_DEFAULT = true

    fun notifyOnCompletion(stored: Boolean?): Boolean = stored ?: NOTIFY_ON_COMPLETION_DEFAULT

    fun notifyOnCompletion(prefs: SharedPreferences): Boolean =
        notifyOnCompletion(
            if (prefs.contains(NOTIFY_ON_COMPLETION)) prefs.getBoolean(NOTIFY_ON_COMPLETION, NOTIFY_ON_COMPLETION_DEFAULT)
            else null,
        )

    fun supportsNotifyOnCompletion(prefs: SharedPreferences): Boolean =
        prefs.getBoolean(SUPPORTS_NOTIFY_ON_COMPLETION, false)

    fun saveSupportsNotifyOnCompletion(prefs: SharedPreferences, supported: Boolean) {
        prefs.edit().putBoolean(SUPPORTS_NOTIFY_ON_COMPLETION, supported).commit()
    }

    fun registrationJson(
        project: String,
        deviceId: String,
        token: String,
        notifyOnCompletion: Boolean,
        bundleId: String = PUSH_REGISTRATION_BUNDLE_ID,
    ): JsonObject = buildJsonObject {
        put("platform", "android"); put("environment", "production")
        put("bundleId", bundleId); put("projectId", project)
        put("deviceId", deviceId); put("token", token)
        put("notifyOnCompletion", notifyOnCompletion)
    }

    /** A server one version behind answers only `{ ok: true }` and does not support the switch. */
    fun parseSupportsNotifyOnCompletion(body: String?): Boolean {
        val text = body ?: return false
        return runCatching {
            val root = Json.parseToJsonElement(text).jsonObject
            val supports = root["supports"] as? JsonObject ?: return@runCatching false
            val flag = supports["notifyOnCompletion"] as? JsonPrimitive ?: return@runCatching false
            !flag.isString && flag.booleanOrNull == true
        }.getOrDefault(false)
    }
}
