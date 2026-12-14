package ai.nuphos.android.mexerica

import ai.nuphos.android.R
import ai.nuphos.android.data.AgentRuntime
import ai.nuphos.android.model.Words
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/** Only the display fields from the computer's last report belong on this device. */
data class RuntimeEngine(val origin: String, val version: String?) {
    companion object {
        const val enabled = false
        private val versions = Regex("""v?[0-9]+\.[0-9]+\.[0-9]+(?:[-+][a-zA-Z0-9_.+-]+)?""")
        fun decode(value: JsonElement?): RuntimeEngine? {
            val obj = value as? JsonObject ?: return null
            fun text(key: String) = (obj[key] as? JsonPrimitive)?.takeIf { it.isString }?.content
            val origin = text("origin")?.takeIf { it == "embedded" || it == "external" } ?: return null
            return RuntimeEngine(origin, text("version")?.takeIf { it.length <= 64 && versions.matches(it) })
        }
    }
}

val AgentRuntime.engineDescription: String?
    get() {
        val host = local ?: return null
        val origin = host.engine?.origin ?: return null
        val label = when {
            provider == "mexerica-engine" && origin == "embedded" -> Words(R.string.mexerica_engine_bundled)
            provider == "opencode" && origin == "external" -> Words(R.string.mexerica_external_opencode)
            provider == "pi" && origin == "external" -> Words(R.string.mexerica_external_pi)
            provider == "opencode" && origin == "legacy" -> return Words(R.string.mexerica_legacy_opencode)
            else -> return null
        }
        return listOfNotNull(label, host.engine.version).joinToString(" · ")
    }
