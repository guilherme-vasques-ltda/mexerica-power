package ai.nuphos.android.mexerica.whatsapp

import ai.nuphos.android.R

/**
 * Every value the server sends, to the text the person reads. The words themselves live in
 * `mexerica_whatsapp_strings.xml` under `apps/android/mexerica/res`, one file per language; an unknown value gets the general text.
 */
internal object WhatsappText {
    fun state(state: String) = when (state) {
        "off" -> R.string.mexerica_whatsapp_state_off
        "pairing" -> R.string.mexerica_whatsapp_state_pairing
        "connected" -> R.string.mexerica_whatsapp_state_connected
        "reconnecting" -> R.string.mexerica_whatsapp_state_reconnecting
        "needs-reconnect" -> R.string.mexerica_whatsapp_state_needs_reconnect
        else -> R.string.mexerica_whatsapp_state_unknown
    }

    fun refusal(reason: String) = when (reason) {
        "bot_gone" -> R.string.mexerica_whatsapp_refusal_bot_gone
        "runtime_unpinned" -> R.string.mexerica_whatsapp_refusal_runtime_unpinned
        "runtime_unavailable" -> R.string.mexerica_whatsapp_refusal_runtime_unavailable
        "runtime_device" -> R.string.mexerica_whatsapp_refusal_runtime_device
        "runtime_not_claude" -> R.string.mexerica_whatsapp_refusal_runtime_not_claude
        "runtime_transport" -> R.string.mexerica_whatsapp_refusal_runtime_transport
        "runtime_signed_out" -> R.string.mexerica_whatsapp_refusal_runtime_signed_out
        "runtime_outdated" -> R.string.mexerica_whatsapp_refusal_runtime_outdated
        else -> R.string.mexerica_whatsapp_refusal_other
    }

    fun wake(mode: String) = when (mode) {
        "on-demand" -> R.string.mexerica_whatsapp_wake_on_demand
        "each-message" -> R.string.mexerica_whatsapp_wake_each_message
        else -> R.string.mexerica_whatsapp_wake_interval
    }

    fun power(power: String) = when (power) {
        "view" -> R.string.mexerica_whatsapp_power_view
        "reply-direct" -> R.string.mexerica_whatsapp_power_reply_direct
        else -> R.string.mexerica_whatsapp_power_reply_groups
    }

    fun sendMode(mode: String) = when (mode) {
        "ask" -> R.string.mexerica_whatsapp_send_ask
        else -> R.string.mexerica_whatsapp_send_auto
    }

    fun problem(problem: WhatsappProblem) = when (problem) {
        WhatsappProblem.Unavailable -> R.string.mexerica_whatsapp_error_unavailable
        WhatsappProblem.Failed -> R.string.mexerica_whatsapp_error_failed
        WhatsappProblem.AlreadyLinked -> R.string.mexerica_whatsapp_error_already_linked
        WhatsappProblem.Expired -> R.string.mexerica_whatsapp_error_expired
        WhatsappProblem.NoticeRequired -> R.string.mexerica_whatsapp_error_notice_required
        WhatsappProblem.Other -> R.string.mexerica_whatsapp_error_other
    }
}
