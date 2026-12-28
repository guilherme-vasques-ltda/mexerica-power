// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android.mexerica

import ai.nuphos.android.R
import ai.nuphos.android.model.Words
import java.io.IOException
import java.net.ConnectException
import java.net.SocketTimeoutException
import java.net.UnknownHostException

/**
 * The one error translator (MEP-402, audit MEP-400 A4): a known server
 * `code` becomes the app's own text, then the HTTP status speaks in general
 * words, then a network failure says what to do — never the Java exception,
 * which carries the server's address. The server's own message is the last
 * resort, for codes nobody has catalogued yet.
 */
object ServerErrorText {
    /** What a failed server reply shows: code first, status second, server text last. */
    fun httpMessage(status: Int, serverMessage: String?, errorCode: String?): String {
        if (errorCode == "forbidden" && serverMessage?.startsWith("Requires one of: ") == true) {
            return Words(R.string.mx_server_error_forbidden_roles, serverMessage.removePrefix("Requires one of: "))
        }
        val byCode = errorCode?.let { codeStringRes(it) }

        if (byCode != null) return Words(byCode)
        // A 429 without a code still carries the wait instructions in the
        // server's own words ("Try again in 15 minutes…"); keep that detail.
        if (status == 429 && !serverMessage.isNullOrBlank()) {
            return PluginsCopy.errorMessage(serverMessage)
        }
        val byStatus = when (status) {
            400 -> R.string.mx_server_error_bad_request
            401 -> R.string.mx_server_error_unauthorized_status
            403 -> R.string.mx_server_error_forbidden_status
            404 -> R.string.mx_server_error_not_found_status
            409 -> R.string.mx_server_error_conflict
            413 -> R.string.mx_server_error_too_large
            429 -> R.string.mx_server_error_too_many_attempts
            in 500..599 -> R.string.mx_server_error_server_problem
            else -> null
        }

        if (byStatus != null) return Words(byStatus)

        return serverMessage?.let(PluginsCopy::errorMessage)
            ?: "Mexerica returned an unexpected response ($status)."
    }

    /** What a connectivity failure shows; null when [e] is not one. */
    fun networkText(e: Throwable): String? = when (e) {
        is SocketTimeoutException -> Words(R.string.mx_server_error_timeout)
        is UnknownHostException -> Words(R.string.mx_server_error_offline)
        is ConnectException -> Words(R.string.mx_server_error_unreachable)
        is IOException -> Words(R.string.mx_server_error_unreachable)
        else -> null
    }

    /** The translated line for [e] when one exists, else null (show [e]'s own text). */
    fun textFor(e: Throwable): String? = networkText(e)

    private fun codeStringRes(code: String): Int? = when (code) {
        "invalid_credentials" -> R.string.mx_server_error_invalid_credentials
        "otp_invalid" -> R.string.mx_server_error_otp_invalid
        "otp_cooldown" -> R.string.mx_server_error_otp_cooldown
        "unauthorized" -> R.string.mx_server_error_unauthorized
        "forbidden" -> R.string.mx_server_error_forbidden
        "validation_error" -> R.string.mx_server_error_validation_error
        "internal_error" -> R.string.mx_server_error_internal_error
        "runtime_offline" -> R.string.mx_server_error_runtime_offline
        "sign_in_failed" -> R.string.mx_server_error_sign_in_failed
        "account_exists" -> R.string.mx_server_error_account_exists
        "invalid_state" -> R.string.mx_server_error_invalid_state
        "vault_approver_required" -> R.string.vault_error_approver_required
        "vault_proof_failed" -> R.string.vault_error_proof_failed
        "vault_proof_limit" -> R.string.vault_error_proof_limit
        "vault_last_enrolled" -> R.string.vault_error_last_enrolled
        "vault_session_required" -> R.string.vault_error_session_required
        "vault_password_changed" -> R.string.vault_error_password_changed
        "vault_password_items_left" -> R.string.vault_error_password_items_left
        "vault_password_not_set" -> R.string.vault_error_password_not_set
        "vault_password_proof_failed" -> R.string.vault_error_password_proof_failed
        "vault_password_device_not_yours" -> R.string.vault_error_password_device_not_yours
        "vault_password_holder_required" -> R.string.vault_error_password_holder_required
        "vault_devices_changed" -> R.string.vault_error_devices_changed
        "invalid_handle" -> R.string.mx_server_error_invalid_handle
        "invalid_mfa_code" -> R.string.mx_server_error_invalid_mfa_code
        "mfa_challenge_expired" -> R.string.mx_server_error_mfa_challenge_expired
        "rate_limited" -> R.string.mx_server_error_rate_limited
        "user_not_found" -> R.string.mx_server_error_user_not_found
        "username_taken" -> R.string.mx_server_error_username_taken
        "profile_name_offensive" -> R.string.publication_review_name
        "invalid_user_code" -> R.string.mx_server_error_invalid_user_code
        "email_not_configured" -> R.string.mx_server_error_email_not_configured
        "session_required" -> R.string.mx_server_error_session_required
        "credential_key_unavailable", "database_credential_key_unavailable" -> R.string.mx_server_error_credential_key_unavailable
        "owns_shared_team" -> R.string.mx_server_error_owns_shared_team
        "ai_consent_required" -> R.string.mx_server_error_ai_consent_required
        "vault_restart_method" -> R.string.vault_restart_error_method
        "vault_restart_attempts" -> R.string.vault_restart_error_attempts
        "vault_restart_challenge_invalid" -> R.string.vault_restart_error_challenge_invalid
        "vault_restart_proof_invalid" -> R.string.vault_restart_error_proof_invalid
        "vault_restart_not_fresh" -> R.string.vault_restart_error_not_fresh
        "vault_restart_identity" -> R.string.vault_restart_error_identity
        "vault_restart_code_sent" -> R.string.vault_restart_error_code_sent
        "vault_restart_email_unavailable" -> R.string.vault_restart_error_email_unavailable
        "vault_restart_limit" -> R.string.vault_restart_error_limit
        "vault_restart_conflict" -> R.string.vault_restart_error_conflict
        "vault_restart_box_reader" -> R.string.vault_restart_error_box_reader
        "vault_restarted" -> R.string.vault_restart_error_restarted
        else -> null
    }
}
