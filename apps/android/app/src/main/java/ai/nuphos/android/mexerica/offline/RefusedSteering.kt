package ai.nuphos.android.mexerica.offline

import ai.nuphos.android.data.AgentChatApi

/** A refusal guarantees that the running turn never received this text. */
internal fun refusedSteering(error: Throwable): Boolean =
    error is AgentChatApi.Conflict.Other && error.status == 409 && error.code == "runtime_steering_unavailable"

/** Recheck the account and team inside the same write that takes ownership of the whole batch. */
internal fun Kept.appendRefused(token: String, active: OfflineAccount?, batch: List<KeptSend>): Kept {
    require(active?.id == account && active.token == token && support.sendOnce)
    val first = batch.first()
    require(team == first.teamId && batch.all { it.teamId == team && it.sessionId == first.sessionId })
    require(sends.count { it.teamId == team && it.sessionId == first.sessionId } + batch.size <= OfflineChat.MAX_SENDS)
    val ids = sends.mapTo(mutableSetOf()) { it.id }
    require(batch.all { ids.add(it.id) })
    return copy(sends = sends + batch)
}
