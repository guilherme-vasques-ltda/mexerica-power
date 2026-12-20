package ai.nuphos.android.mexerica.vaultrestart

import ai.nuphos.android.R
import ai.nuphos.android.data.NuphosApi
import ai.nuphos.android.model.Words
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle

/**
 * What this phone says once the Vault was started again on another device (MEP-731): any Vault write it
 * makes is refused with 403 `vault_restarted`, and the notice says when, and which generation is current.
 */
object VaultRestartNotice {
    const val RESTARTED = "vault_restarted"

    fun isRetired(e: Throwable) = e is NuphosApi.Failure.Http && e.code == 403 && e.errorCode == RESTARTED

    /** The notice for a failed write, or null when [e] is not this phone being retired. */
    suspend fun forFailure(e: Throwable, routes: VaultRestartRoutes, format: (Instant) -> String = ::localTime): String? {
        if (!isRetired(e)) return null
        return text(runCatching { routes.notice() }.getOrNull(), format)
    }

    /** What the Vault page learns when it opens: whether the server offers starting again, and the notice on a retired phone. */
    data class Opened(val announced: Boolean, val notice: String?)

    /** Without the announcement nothing else is asked, and nothing is offered. */
    suspend fun onOpen(routes: VaultRestartRoutes, format: (Instant) -> String = ::localTime): Opened {
        if (!routes.announced()) return Opened(false, null)
        val notice = runCatching { routes.notice() }.getOrNull()
        return Opened(true, notice?.takeIf { it.retiredHere }?.let { text(it, format) })
    }

    fun text(notice: RestartNotice?, format: (Instant) -> String = ::localTime): String {
        val at = notice?.restartedAt?.let { runCatching { Instant.parse(it) }.getOrNull() }
        return if (notice != null && at != null) Words(R.string.vault_restart_retired_notice, format(at), notice.generation)
        else Words(R.string.vault_restart_error_restarted)
    }

    private fun localTime(at: Instant): String =
        DateTimeFormatter.ofLocalizedDateTime(FormatStyle.MEDIUM, FormatStyle.SHORT).withZone(ZoneId.systemDefault()).format(at)
}
