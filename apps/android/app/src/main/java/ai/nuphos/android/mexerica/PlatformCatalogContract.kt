package ai.nuphos.android.mexerica

import ai.nuphos.android.R
import ai.nuphos.android.data.JsonValue
import androidx.annotation.StringRes

enum class PluginOrigin { Builtin, Installed, Remote }

enum class PluginState { Available, Unavailable, Error }

/** One plugin as the server's catalog lists it. */
data class PlatformPlugin(
    val id: String,
    val name: String,
    val description: String,
    val version: String,
    val origin: PluginOrigin,
    val state: PluginState,
)

/** "Not available" means: keep the screen as this app had it before; it never carries a reason. */
sealed interface PlatformResult {
    data object NotAvailable : PlatformResult
    data class Available(val plugins: List<PlatformPlugin>) : PlatformResult
}

enum class PlatformStatus(@StringRes val text: Int, @StringRes val reason: Int) {
    Active(R.string.mexerica_platform_active, R.string.mexerica_platform_reason_active),
    Off(R.string.mexerica_platform_off, R.string.mexerica_platform_reason_off),
    Unavailable(R.string.mexerica_platform_unavailable, R.string.mexerica_platform_reason_unavailable),
}

/** What a card shows; a null [name] is drawn as "Mexerica Plugins", and a null [descriptionRes] as [description]. */
data class PlatformCard(
    val key: String,
    val name: String?,
    val description: String,
    @StringRes val descriptionRes: Int?,
    val version: String,
    @StringRes val origin: Int,
    val status: PlatformStatus,
)

/** The rules Desktop's `shared/mexerica/plugin-catalog.ts` and `plugins/platform/model.ts` apply, for the Connectors screen. */
object PlatformCatalogContract {
    const val SUPPORTED_PLATFORM = 1.0
    const val SUPPORTED_API = 1.0
    const val MAX_PLUGINS = 200
    private const val PREFIX = "mexerica."
    private const val WHATSAPP = "${PREFIX}whatsapp"
    private const val GMAIL = "${PREFIX}gmail"
    private val OWN_TILE = setOf("capy", "devin", "cursor", "paradev", "t3", "cloudroom")
    private val INTERNAL = Regex("mexerica\\.|nuphos|mcp__|engine|runtime|harness", RegexOption.IGNORE_CASE)
    private val ORIGINS = mapOf("builtin" to PluginOrigin.Builtin, "installed" to PluginOrigin.Installed, "remote" to PluginOrigin.Remote)
    private val STATES = mapOf("available" to PluginState.Available, "unavailable" to PluginState.Unavailable, "error" to PluginState.Error)

    fun capabilitiesPath(teamId: String) = "mexerica-plugins/v1/${segment(teamId)}/capabilities"
    fun catalogPath(teamId: String) = "mexerica-plugins/v1/${segment(teamId)}/catalog"

    private fun segment(value: String): String {
        require(value.isNotEmpty() && '/' !in value)
        return value
    }

    /** True only when the server announces the exact platform and API version this app speaks. */
    fun announced(body: JsonValue?): Boolean {
        val platform = body?.get("platform") ?: return false
        return platform["version"]?.numberValue == SUPPORTED_PLATFORM && platform["apiVersion"]?.numberValue == SUPPORTED_API
    }

    private fun text(value: JsonValue?, max: Int) = value?.stringValue?.takeIf { it.isNotEmpty() && it.length <= max }

    /** A well-formed item whose origin or state this app does not know: left out, never the whole catalog. */
    private object Unknown

    private fun decode(row: JsonValue): Any? {
        val id = text(row["id"], 80) ?: return null
        val name = text(row["name"], 120) ?: return null
        val version = text(row["version"], 40) ?: return null
        val description = row["description"]?.stringValue ?: return null
        val originText = row["origin"]?.stringValue ?: return null
        val stateText = row["state"]?.stringValue ?: return null
        val kinds = row["kind"]?.arrayValue ?: return null
        if (kinds.any { it.stringValue == null }) return null
        val origin = ORIGINS[originText] ?: return Unknown
        val state = STATES[stateText] ?: return Unknown
        return PlatformPlugin(id, name, description.take(500), version, origin, state)
    }

    /** The whole answer or nothing for a malformed item; an item this app cannot name is left out. */
    fun decodeCatalog(body: JsonValue?): List<PlatformPlugin>? {
        if (body?.get("version")?.numberValue != SUPPORTED_PLATFORM) return null
        val rows = body["plugins"]?.arrayValue ?: return null
        if (rows.size > MAX_PLUGINS) return null
        return rows.mapNotNull { row ->
            when (val decoded = decode(row)) {
                null -> return null
                is PlatformPlugin -> decoded
                else -> null
            }
        }
    }

    private fun providerOf(id: String) = id.removePrefix(PREFIX).takeIf { id.startsWith(PREFIX) && it in OWN_TILE }

    /** WhatsApp and the delegation services already have their own tile; the platform adds no second one. */
    private fun hasOwnTile(id: String) = id == WHATSAPP || providerOf(id) != null

    /** A name or line the server wrote is shown only when it names no internal part. */
    private fun safe(value: String) = if (INTERNAL.containsMatchIn(value)) "" else PluginsCopy.errorMessage(value.trim())

    private fun statusOf(state: PluginState) = when (state) {
        PluginState.Available -> PlatformStatus.Active
        PluginState.Unavailable -> PlatformStatus.Off
        PluginState.Error -> PlatformStatus.Unavailable
    }

    private fun originText(origin: PluginOrigin) = when (origin) {
        PluginOrigin.Builtin -> R.string.mexerica_platform_origin_builtin
        PluginOrigin.Installed, PluginOrigin.Remote -> R.string.mexerica_platform_origin_third_party
    }

    /** One card per identity (the server's id is the identity); the ones with an old tile are left out. */
    fun cards(plugins: List<PlatformPlugin>): List<PlatformCard> {
        val seen = HashSet<String>()
        return plugins.mapNotNull { plugin ->
            if (hasOwnTile(plugin.id) || !seen.add(plugin.id)) return@mapNotNull null
            val gmail = plugin.id == GMAIL
            PlatformCard(
                key = plugin.id,
                name = safe(plugin.name).ifEmpty { null },
                description = if (gmail) "" else safe(plugin.description),
                descriptionRes = if (gmail) R.string.mexerica_platform_gmail else null,
                version = plugin.version,
                origin = originText(plugin.origin),
                status = statusOf(plugin.state),
            )
        }
    }

    /** The server's refusal codes (a suspended plugin, a denied action) as plain translated sentences. */
    @StringRes
    fun refusalText(code: String?): Int = when (code) {
        "plugin_suspended" -> R.string.mexerica_platform_refusal_suspended
        "team_not_approved" -> R.string.mexerica_platform_refusal_team
        "holder_not_granted" -> R.string.mexerica_platform_refusal_holder
        "bot_not_granted" -> R.string.mexerica_platform_refusal_bot
        "channel_not_granted" -> R.string.mexerica_platform_refusal_channel
        "server_denied" -> R.string.mexerica_platform_refusal_server
        "legacy_denied", "overlay_denied" -> R.string.mexerica_platform_refusal_service
        "not_declared", "unavailable", "plugin_permission_denied" -> R.string.mexerica_platform_refusal_cannot
        else -> R.string.mexerica_platform_refusal_default
    }
}
