// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android.data

import ai.nuphos.android.mexerica.RuntimeEngine
import ai.nuphos.android.model.Words
import ai.nuphos.android.R
import kotlinx.serialization.json.*

/** How the conversation's computer stands right now, as its chat tells it. */
sealed interface ComputerPresence {
    data object Online : ComputerPresence
    data object Offline : ComputerPresence
    /** A paused Box: sending a message resumes it. */
    data class Paused(val label: String) : ComputerPresence
    /** A Box that is still coming up: it goes online by itself. */
    data class Starting(val label: String) : ComputerPresence

    companion object {
        /** Only the device list says an offline Box is paused or starting. A runtime with no computer is online. */
        fun of(host: RuntimeHost?, devices: List<RuntimeDevice>): ComputerPresence {
            if (host?.online != false) return Online
            val device = devices.firstOrNull { it.id == host.deviceId }
            return when (device?.box?.state) {
                "paused" -> Paused(device.label)
                "creating", "connecting" -> Starting(device.label)
                else -> Offline
            }
        }

        /** Whether a message can go to this runtime now: a paused Box wakes for it. */
        fun reachable(host: RuntimeHost?, devices: List<RuntimeDevice>): Boolean = of(host, devices).let { it is Online || it is Paused }

        /**
         * The workspace's Box that brings its runtime by itself, while it has no runtime yet: one coming
         * up, or one whose host is up but whose runtime is not listed yet, as a host goes online before
         * its runtime is listed (#4839). A running Box whose host is down is not on its way.
         */
        fun starting(devices: List<RuntimeDevice>): Starting? = devices.firstOrNull {
            it.box?.state in listOf("creating", "connecting") || (it.box?.state == "running" && it.online)
        }?.let { Starting(it.label) }
    }
}

data class RuntimeHost(val deviceId: String?, val deviceLabel: String?, val online: Boolean?, val agentLabel: String? = null,
    val engine: RuntimeEngine? = null)
/** `box`: present only for a Box. */
data class RuntimeDevice(val id: String, val label: String, val online: Boolean, val box: Box?,
    val metricsStatus: String, val cpuPercent: Double?, val memory: Capacity?, val disk: Capacity?, val access: String? = null, val desktopRuntimeId: String? = null,
    val computerAccess: ComputerAccess? = null, /** MEP-1145: null when the server or the computer's app does not say. */ val computerPaused: Boolean? = null,
    /** Node's `process.platform` of the computer, such as `win32`; null from an older server. */ val platform: String? = null) {
    /** Whether the viewer owns or manages this computer, as the backend decides who may sign its agents in, add runtimes or resume it. */
    val canManage get() = access in setOf("owner", "manage")
    val canAddRuntime get() = !isStockBox && online && canManage && (box == null || box.state == "running")
    val isStockBox get() = box?.stock == true
    val stockSuspended get() = isStockBox && box?.suspended == true
    /** MEP-393: standing agent access, present only for who manages the computer. */
    data class ComputerAccess(val screen: Boolean = false, val apps: Boolean = false, val terminal: Boolean = false)
    /** `state`: what instabox says of its machine, such as `paused`. */
    data class Box(val state: String?, val stock: Boolean = false, val suspended: Boolean = false)
    data class Capacity(val used: Double, val total: Double) {
        val percent get() = (used / total * 100).toInt().coerceIn(0, 100)
    }
}

/** Only display fields are retained. No host address, account or Box credentials. */
fun decodeRuntimeDevices(value: JsonObject): List<RuntimeDevice> {
    val devices = value["devices"] as? JsonArray ?: throw NuphosApi.Failure.InvalidResponse
    return devices.map { entry ->
        val obj = entry as? JsonObject ?: throw NuphosApi.Failure.InvalidResponse
        fun text(key: String) = (obj[key] as? JsonPrimitive)?.takeIf { it.isString }?.content
        val id = text("deviceId")?.takeIf { it.isNotBlank() && it.length <= 200 } ?: throw NuphosApi.Failure.InvalidResponse
        val online = (obj["online"] as? JsonPrimitive)?.booleanOrNull == true
        val status = text("metricsStatus") ?: "unavailable"
        val metrics = (obj["metrics"] as? JsonObject)?.takeIf { online && status == "live" }
        fun capacity(key: String): RuntimeDevice.Capacity? {
            val capacity = metrics?.get(key) as? JsonObject ?: return null
            val used = (capacity["used"] as? JsonPrimitive)?.doubleOrNull ?: return null
            val total = (capacity["total"] as? JsonPrimitive)?.doubleOrNull ?: return null
            return if (used.isFinite() && total.isFinite() && used >= 0 && total > 0 && used <= total)
                RuntimeDevice.Capacity(used, total) else null
        }
        val box = (obj["box"] as? JsonObject)?.let {
            RuntimeDevice.Box(
                (it["state"] as? JsonPrimitive)?.takeIf { state -> state.isString }?.content,
                (it["provider"] as? JsonPrimitive)?.content == "stock",
                (it["suspended"] as? JsonPrimitive)?.booleanOrNull == true,
            )
        }
        val accessObj = obj["computerAccess"] as? JsonObject
        val standing = accessObj?.let {
            RuntimeDevice.ComputerAccess(
                screen = (it["screen"] as? JsonPrimitive)?.booleanOrNull == true,
                apps = (it["apps"] as? JsonPrimitive)?.booleanOrNull == true,
                terminal = (it["terminal"] as? JsonPrimitive)?.booleanOrNull == true,
            )
        }
        RuntimeDevice(id, text("label") ?: Words(R.string.fixed_computer), online, box, status,
            (metrics?.get("cpuPercent") as? JsonPrimitive)?.doubleOrNull?.takeIf { it.isFinite() && it in 0.0..100.0 },
            capacity("memory"), capacity("disk"), text("access"),
            text("desktopRuntimeId")?.takeIf { it.isNotBlank() }, standing,
            (obj["computerPaused"] as? JsonPrimitive)?.booleanOrNull, text("platform"))
    }.also { if (it.map(RuntimeDevice::id).distinct().size != it.size) throw NuphosApi.Failure.InvalidResponse }
}
