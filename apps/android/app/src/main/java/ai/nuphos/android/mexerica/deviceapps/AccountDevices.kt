package ai.nuphos.android.mexerica.deviceapps

import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.data.NuphosApi

/** One of the person's devices. [apps] is empty when it can connect none, and null when that is not verified. */
data class AccountDevice(
    val id: String,
    val label: String?,
    val platform: String,
    val online: Boolean?,
    val current: Boolean,
    val apps: List<String>?,
) {
    val isPhone get() = platform == "ios" || platform == "android"

    /** Its own name, or its system's when it registered without one. */
    val name get() = label?.takeIf { it.isNotBlank() } ?: SYSTEMS[platform] ?: platform

    private companion object {
        val SYSTEMS = mapOf("macos" to "Mac", "windows" to "Windows", "linux" to "Linux", "ios" to "iPhone", "android" to "Android")
    }
}

/** The read-only list of the person's devices and the apps each can connect (MEP-1615). It gives no access. */
class AccountDevicesApi(private val http: suspend (path: String, query: List<Pair<String, String>>) -> String) {
    constructor(token: String) : this({ path, query -> AgentChatApi.send("GET", path, token, query) })

    /** False on an older server (404), one with device apps off, or another version of the list. */
    suspend fun offered(): Boolean = try {
        JsonValue.parse(http("$ROOT/capabilities", emptyList()))?.get("deviceApps")?.get("accountDevices")?.numberValue == VERSION
    } catch (e: AgentChatApi.Conflict.Other) {
        if (e.status == 404) false else throw e
    }

    /** The whole list, this device first, or a failure: a malformed answer is never an empty list. */
    suspend fun list(teamId: String): List<AccountDevice> =
        (JsonValue.parse(http("$ROOT/account-devices", listOf("teamId" to teamId)))?.get("devices")?.arrayValue ?: throw NuphosApi.Failure.InvalidResponse)
            .map { parse(it) ?: throw NuphosApi.Failure.InvalidResponse }
            .sortedByDescending { it.current }

    private fun parse(row: JsonValue): AccountDevice? {
        val named = row["apps"]
        val apps = if (named == null) null else (named.arrayValue ?: return null).mapNotNull { it.stringValue }
        val known = apps?.filter { it in KNOWN }
        return AccountDevice(
            id = row["deviceId"]?.stringValue?.takeIf { it.isNotEmpty() } ?: return null,
            label = row["label"]?.stringValue,
            platform = row["platform"]?.stringValue ?: return null,
            online = row["online"]?.boolValue,
            current = row["current"]?.boolValue == true,
            apps = known?.takeUnless { it.isEmpty() && apps.isNotEmpty() },
        )
    }

    private companion object {
        const val ROOT = "agent/mexerica-device-apps"
        const val VERSION = 1.0
        val KNOWN = setOf("calendar", "reminders", "notes", "contacts", "location", "health")
    }
}
