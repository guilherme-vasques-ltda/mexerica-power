package ai.nuphos.android.mexerica.voice

import ai.nuphos.android.R
import ai.nuphos.android.ui.LocalAuthSession
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch

private fun named(provider: String) = VoiceKey.NAMES[provider] ?: provider

/** The reserve part under a function's main provider, apart from it: its title, then its own controls. */
@Composable
internal fun ReserveBox(name: String, content: @Composable ColumnScope.() -> Unit) {
    Column(Modifier.fillMaxWidth().testTag("mexerica-voice-reserve-$name"), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
        Text(stringResource(R.string.mexerica_voice_reserve_title), style = MaterialTheme.typography.titleSmall)
        Text(stringResource(R.string.mexerica_voice_reserve_help), style = MaterialTheme.typography.bodySmall)
        content()
    }
}

/** Off, on for this main provider, or kept but not in effect until it is authorized again. */
@Composable
internal fun ReserveStatus(primary: String?, current: ReserveView<*>?) {
    val text = when {
        current == null -> stringResource(R.string.mexerica_voice_reserve_off)
        current.appliesTo(primary) -> stringResource(R.string.mexerica_voice_reserve_on, named(current.value.destination), named(current.value.primaryProvider))
        else -> stringResource(R.string.mexerica_voice_reserve_inactive, named(current.value.destination))
    }
    Text(text, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.testTag("mexerica-voice-reserve-status"))
}

/**
 * What the person authorizes, in their language, before a reserve is turned on or its destination changes: the main
 * provider, who else receives the data, what it receives, that it may be billed to their key, when the switch happens
 * and, for several Bots, which ones. Its own confirmation, apart from saving the main voice or hearing a preview.
 */
@Composable
internal fun ReserveNotice(area: ReserveArea, reserve: Reserve, bots: List<String>?, onConfirm: () -> Unit, onDismiss: () -> Unit) {
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(stringResource(R.string.mexerica_voice_reserve_notice_title)) },
        text = {
            Column(Modifier.testTag("mexerica-voice-reserve-notice"), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(stringResource(R.string.mexerica_voice_reserve_notice_primary, named(reserve.primaryProvider)))
                Text(stringResource(R.string.mexerica_voice_reserve_notice_destination, named(reserve.destination)), fontWeight = FontWeight.SemiBold)
                Text(stringResource(if (area == ReserveArea.ReadAloud) R.string.mexerica_voice_reserve_notice_read_data else R.string.mexerica_voice_reserve_notice_dictation_data))
                Text(stringResource(R.string.mexerica_voice_reserve_notice_cost, named(reserve.destination)))
                Text(stringResource(R.string.mexerica_voice_reserve_notice_when))
                if (!bots.isNullOrEmpty()) Text(stringResource(R.string.mexerica_voice_reserve_notice_bots, bots.joinToString(", ")),
                    modifier = Modifier.testTag("mexerica-voice-reserve-notice-bots"))
            }
        },
        confirmButton = {
            Button(onClick = onConfirm, modifier = Modifier.testTag("mexerica-voice-reserve-accept")) { Text(stringResource(R.string.mexerica_voice_reserve_accept)) }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text(stringResource(R.string.cancel)) } },
    )
}

/** The buttons under a reserve that is not being edited: set or change it, authorize it again, turn it off. */
@Composable
private fun ReserveActions(
    current: ReserveView<*>?, primary: String, destinations: List<String>, busy: Boolean,
    onEdit: () -> Unit, onAgain: () -> Unit, onTurnOff: (() -> Unit)?,
) {
    if (destinations.isEmpty() && current == null) {
        Text(stringResource(R.string.mexerica_voice_reserve_none), style = MaterialTheme.typography.bodySmall, modifier = Modifier.testTag("mexerica-voice-reserve-none"))
    }
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
        if (destinations.isNotEmpty()) OutlinedButton(enabled = !busy, onClick = onEdit, modifier = Modifier.testTag("mexerica-voice-reserve-setup")) {
            Text(stringResource(if (current == null) R.string.mexerica_voice_reserve_setup else R.string.mexerica_voice_reserve_change))
        }
        if (current != null && !current.appliesTo(primary) && current.value.primaryProvider == primary && current.value.destination in destinations) {
            TextButton(enabled = !busy, onClick = onAgain, modifier = Modifier.testTag("mexerica-voice-reserve-again")) { Text(stringResource(R.string.mexerica_voice_reserve_again)) }
        }
        if (onTurnOff != null) TextButton(enabled = !busy, onClick = onTurnOff, modifier = Modifier.testTag("mexerica-voice-reserve-off")) {
            Text(stringResource(R.string.mexerica_voice_reserve_turn_off))
        }
    }
}

/**
 * A reading reserve for [primary]: a destination the person has a working key for, its model, voice and announced
 * adjustments from the same catalog, a preview only on a tap, and the authorization apart.
 */
@Composable
internal fun ReadReserveEditor(
    primary: String, offer: ReserveOffer, current: ReserveView<ReadReserve>?, busy: Boolean,
    api: VoiceApi, areas: BotVoiceAreasOffer?, bots: List<String>?,
    onActivate: (ReadReserve) -> Unit, onTurnOff: (() -> Unit)?, status: Boolean = true,
) {
    var catalog by remember(api) { mutableStateOf<Map<String, SpeechVoiceOffer>?>(null) }
    LaunchedEffect(api) { catalog = runCatching { api.speechVoices() }.getOrNull() }
    val usable = VoiceOffer.keys.filter { it.working && catalog?.containsKey(it.provider) == true }.map { it.provider }
    val destinations = offer.destinations(primary, usable)
    var editing by remember(primary, current) { mutableStateOf<ReadChoice.Cloud?>(null) }
    var notice by remember(primary, current) { mutableStateOf<ReadReserve?>(null) }
    fun start(provider: String) = catalog?.get(provider)?.chosen?.let { ReadChoice.Cloud(provider, it.model, it.voice) }
    if (status) ReserveStatus(primary, current)
    val draft = editing
    if (draft == null) {
        ReserveActions(current, primary, destinations, busy,
            onEdit = { editing = current?.value?.choice?.takeIf { it.provider in destinations } ?: start(destinations.first()) },
            onAgain = { notice = current?.value }, onTurnOff = onTurnOff)
    } else {
        Choice(R.string.mexerica_voice_reserve_destination, draft.provider, destinations, ::named, !busy, "mexerica-voice-reserve-destination") { picked ->
            start(picked)?.let { editing = it }
        }
        val list = catalog?.get(draft.provider)
        if (list != null && list.models.size > 1) Choice(R.string.mexerica_voice_model, draft.model.orEmpty(), list.models, { it }, !busy, "mexerica-voice-reserve-model") {
            editing = draft.copy(model = it, tuning = null)
        }
        if (list != null) Choice(R.string.mexerica_voice_voice, draft.voice, list.voices, SpeechVoices::label, !busy, "mexerica-voice-reserve-voice") {
            editing = draft.copy(voice = it)
        }
        if (areas != null) Tuning(areas.controls(BotVoiceArea.ReadAloud, draft.provider, draft.model), draft.tuning ?: ReadTuning()) {
            editing = draft.copy(tuning = it.takeUnless(ReadTuning::empty))
        }
        ReadPreview(api, draft, "mexerica-voice-reserve-preview")
        ReserveEditButtons(busy, onActivate = { notice = ReadReserve(primary, draft) }, onCancel = { editing = null })
    }
    notice?.let { reserve ->
        ReserveNotice(ReserveArea.ReadAloud, reserve, bots, onConfirm = { notice = null; editing = null; onActivate(reserve) }, onDismiss = { notice = null })
    }
}

/** A dictation reserve for [primary]: only the destination, with no preview; the recording is never played here. */
@Composable
internal fun DictationReserveEditor(
    primary: String, offer: ReserveOffer, current: ReserveView<DictationReserve>?, busy: Boolean,
    onActivate: (DictationReserve) -> Unit, onTurnOff: (() -> Unit)?,
) {
    val usable = VoiceOffer.keys.filter { it.working }.map { it.provider }
    val destinations = offer.destinations(primary, usable)
    var editing by remember(primary, current) { mutableStateOf<String?>(null) }
    var notice by remember(primary, current) { mutableStateOf<DictationReserve?>(null) }
    ReserveStatus(primary, current)
    val draft = editing
    if (draft == null) {
        ReserveActions(current, primary, destinations, busy,
            onEdit = { editing = current?.value?.provider?.takeIf { it in destinations } ?: destinations.first() },
            onAgain = { notice = current?.value }, onTurnOff = onTurnOff)
    } else {
        Choice(R.string.mexerica_voice_reserve_destination, draft, destinations, ::named, !busy, "mexerica-voice-reserve-destination") { editing = it }
        ReserveEditButtons(busy, onActivate = { notice = DictationReserve(primary, draft) }, onCancel = { editing = null })
    }
    notice?.let { reserve ->
        ReserveNotice(ReserveArea.Dictation, reserve, null, onConfirm = { notice = null; editing = null; onActivate(reserve) }, onDismiss = { notice = null })
    }
}

@Composable
private fun ReserveEditButtons(busy: Boolean, onActivate: () -> Unit, onCancel: () -> Unit) {
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
        Button(enabled = !busy, onClick = onActivate, modifier = Modifier.testTag("mexerica-voice-reserve-activate")) { Text(stringResource(R.string.mexerica_voice_reserve_activate)) }
        TextButton(onClick = onCancel) { Text(stringResource(R.string.cancel)) }
    }
}

/** What went wrong with a reserve, in words; nothing is tried again by itself. */
@Composable
internal fun ReserveProblem(problem: BotVoiceAreaModel.Problem?) {
    problem ?: return
    Text(stringResource(reserveProblem(problem)), color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall,
        modifier = Modifier.testTag("mexerica-voice-reserve-problem"))
}

internal fun reserveProblem(problem: BotVoiceAreaModel.Problem) = when (problem) {
    BotVoiceAreaModel.Problem.Read -> R.string.mexerica_bot_voice_problem_read
    BotVoiceAreaModel.Problem.Conflict -> R.string.mexerica_bot_voice_problem_conflict
    BotVoiceAreaModel.Problem.KeyMissing -> R.string.mexerica_bot_voice_problem_key
    BotVoiceAreaModel.Problem.Invalid, BotVoiceAreaModel.Problem.ReserveInvalid -> R.string.mexerica_voice_reserve_problem_invalid
    BotVoiceAreaModel.Problem.NoticeRequired -> R.string.mexerica_voice_reserve_problem_notice
    BotVoiceAreaModel.Problem.Gone -> R.string.mexerica_bot_voice_problem_gone
    BotVoiceAreaModel.Problem.Failed -> R.string.mexerica_bot_voice_problem_failed
}

/** The account's reserve, read when shown; while it is not read, nothing can change and nothing is marked. */
@Composable
private fun <R : Reserve> AccountReserve(model: AccountReserveModel<R>, name: String, content: @Composable (AccountReserve<R>) -> Unit) {
    val scope = rememberCoroutineScope()
    LaunchedEffect(model) { model.load() }
    ReserveBox(name) {
        val shown = model.shown
        if (shown == null) {
            Text(stringResource(if (model.problem == BotVoiceAreaModel.Problem.Read) R.string.mexerica_bot_voice_problem_read else R.string.mexerica_voice_keys_loading),
                style = MaterialTheme.typography.bodySmall, modifier = Modifier.testTag("mexerica-voice-reserve-unread"))
            if (model.problem == BotVoiceAreaModel.Problem.Read) TextButton(onClick = { scope.launch { model.load() } }) { Text(stringResource(R.string.try_again)) }
            return@ReserveBox
        }
        content(shown)
        ReserveProblem(model.problem)
    }
}

/** Under the account's reading provider, only where the server offers a reserve after it. */
@Composable
internal fun AccountReadReserve(offer: VoiceCapabilities, primary: String, api: VoiceApi) {
    val reserve = offer.reserve?.readAloud ?: return
    if (primary !in reserve.primary) return
    val token = LocalAuthSession.current.token ?: return
    val model = remember(token) { VoiceReserves.read(token) }
    val scope = rememberCoroutineScope()
    AccountReserve(model, "read") { shown ->
        ReadReserveEditor(primary, reserve, shown.view, model.busy, api, offer.botVoiceAreas, null,
            onActivate = { scope.launch { model.save(it) } },
            onTurnOff = shown.view?.let { { scope.launch { model.save(null) } } })
    }
}

/** Under the account's dictation provider, only where the server offers a reserve after it. */
@Composable
internal fun AccountDictationReserve(offer: VoiceCapabilities, primary: String) {
    val reserve = offer.reserve?.dictation ?: return
    if (primary !in reserve.primary) return
    val token = LocalAuthSession.current.token ?: return
    val model = remember(token) { VoiceReserves.dictation(token) }
    val scope = rememberCoroutineScope()
    AccountReserve(model, "dictation") { shown ->
        DictationReserveEditor(primary, reserve, shown.view, model.busy,
            onActivate = { scope.launch { model.save(it) } },
            onTurnOff = shown.view?.let { { scope.launch { model.save(null) } } })
    }
}
