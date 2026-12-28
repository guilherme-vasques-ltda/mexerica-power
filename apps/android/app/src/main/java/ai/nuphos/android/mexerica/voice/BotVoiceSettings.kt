package ai.nuphos.android.mexerica.voice

import ai.nuphos.android.R
import ai.nuphos.android.mexerica.bottools.BotTools
import ai.nuphos.android.mexerica.bottools.BotToolsApi
import ai.nuphos.android.mexerica.bottools.BotToolsEntry
import ai.nuphos.android.mexerica.bottools.BotToolsModel
import ai.nuphos.android.mexerica.whatsapp.SwitchRow
import ai.nuphos.android.model.AgentConversation
import ai.nuphos.android.session.AgentStore
import ai.nuphos.android.ui.LocalAuthSession
import ai.nuphos.android.ui.components.AgentAvatar
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Groups
import androidx.compose.material3.Button
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Slider
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Job
import kotlinx.coroutines.job
import kotlinx.coroutines.launch

/** The person's own Bots in the selected team, as the Bots list has them; null outside the signed-in shell. */
fun interface OwnBots {
    fun read(): Pair<String, List<AgentConversation>>?

    companion object {
        fun of(store: AgentStore) = OwnBots { store.selectedTeam?.id?.let { team -> team to mine(team, store.bots) } }

        /** Only Bots this person made in [team]: a Bot they only listen to, assist or administer never shows here. */
        fun mine(team: String, bots: List<AgentConversation>) = bots.filter { it.isOwner == true && it.archivedAt == null && (it.teamId ?: team) == team }
    }
}

val LocalOwnBots = compositionLocalOf<OwnBots?> { null }

/** The tabs of the Voice screen, as the Bots' voice is set: reading and dictation, live conversation, files. */
enum class VoiceTab(val tag: String, val title: Int, val shortTitle: Int) {
    Speech("speech", R.string.mexerica_voice_tab_speech, R.string.mexerica_voice_short_speech),
    Live("live", R.string.mexerica_voice_tab_live, R.string.mexerica_voice_short_live),
    Files("files", R.string.mexerica_voice_tab_files, R.string.mexerica_voice_short_files),
}

@Composable
internal fun VoiceTabs(tab: VoiceTab, onPick: (VoiceTab) -> Unit) {
    Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).testTag("mexerica-voice-tabs"),
        horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        VoiceTab.entries.forEach { entry ->
            val title = stringResource(entry.title)
            FilterChip(selected = entry == tab, onClick = { onPick(entry) }, label = { Text(stringResource(entry.shortTitle)) },
                modifier = Modifier.testTag("mexerica-voice-tab-${entry.tag}").semantics { contentDescription = title })
        }
    }
}

/** "All", then each of the person's Bots with its face; [selected] null is All. */
@Composable
internal fun BotVoiceRow(bots: List<AgentConversation>, selected: String?, onPick: (String?) -> Unit) {
    Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalAlignment = Alignment.CenterVertically) {
        FilterChip(
            selected = selected == null, onClick = { onPick(null) }, shape = CircleShape,
            leadingIcon = { Icon(Icons.Outlined.Groups, contentDescription = null, modifier = Modifier.size(18.dp)) },
            label = { Text(stringResource(R.string.mexerica_bot_voice_all, bots.size)) },
            modifier = Modifier.testTag("mexerica-bot-voice-all"),
        )
        bots.forEach { bot ->
            FilterChip(
                selected = selected == bot.sessionId, onClick = { onPick(bot.sessionId) }, shape = CircleShape,
                leadingIcon = { AgentAvatar(bot.sessionId, bot.agentRuntime, size = 24.dp, showBadge = false) },
                label = { Text(bot.title.ifBlank { stringResource(R.string.mexerica_bot_voice_unnamed) }, maxLines = 1) },
                modifier = Modifier.testTag("mexerica-bot-voice-bot-${bot.sessionId}"),
            )
        }
    }
}

/** The models in each area for the person's Bots in one team, read once the screen opens. */
internal class BotVoiceModels(api: BotVoiceAreasApi, teamId: String) {
    /** The reading area, with its reserve where the server offers it. */
    val read = BotVoiceAreaModel(api, BotVoiceAreasApi.READ, teamId)
    val live = BotVoiceAreaModel(api, BotVoiceAreasApi.LIVE, teamId)
    val tools = BotVoiceAreaModel(api, BotVoiceAreasApi.TOOLS, teamId)
}

/**
 * The Bots' part of one tab: All or one Bot, its own setting for this area only, save or apply to all, and undo.
 * Shown only on a server that announces `botVoiceAreas`; files also work with the earlier Bot tools routes.
 */
@Composable
internal fun BotVoicePart(tab: VoiceTab, offer: VoiceCapabilities, api: VoiceApi) {
    val own = LocalOwnBots.current?.read() ?: return
    val (teamId, bots) = own
    if (bots.isEmpty()) return
    val token = LocalAuthSession.current.token ?: return
    val areas = offer.botVoiceAreas
    if (areas == null && tab != VoiceTab.Files) return
    if (areas != null && tab == VoiceTab.Files && areas.translation == null) return
    var selected by rememberSaveable(teamId) { mutableStateOf<String?>(null) }
    if (selected != null && bots.none { it.sessionId == selected }) selected = null
    VoiceArea(R.string.mexerica_bot_voice_bots, null, "bots-${tab.tag}") {
    Column(Modifier.testTag("mexerica-bot-voice-${tab.tag}"), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        BotVoiceRow(bots, selected) { selected = it }
        if (areas == null) {
            // An earlier server: each Bot's tools through their own routes, one Bot at a time.
            val bot = selected
            if (bot == null) Text(stringResource(R.string.mexerica_bot_voice_pick_bot), style = MaterialTheme.typography.bodySmall)
            else {
                val model = remember(bot, token) { BotToolsModel(BotToolsApi(token), bot) }
                LaunchedEffect(model) { model.load() }
                BotToolsEntry(model)
            }
            return@Column
        }
        val reserve = offer.reserve?.readAloud
        val models = remember(token, teamId, reserve != null) { BotVoiceModels(BotVoiceAreasApi(api, areas.maxBots, reserve != null), teamId) }
        val ids = bots.map { it.sessionId }
        when (tab) {
            VoiceTab.Speech -> {
                LaunchedEffect(models, ids) { models.read.load(ids) }
                AreaEditor(models.read, ids, selected, tab, ReadAloudValue(true, null), token,
                    after = if (reserve == null) null else { draft -> BotReadReserve(models.read, bots, selected, draft, reserve, areas, api, token) }) { draft, set -> ReadEditor(draft, set, offer, areas, api) }
            }
            VoiceTab.Live -> {
                LaunchedEffect(models, ids) { models.live.load(ids) }
                AreaEditor(models.live, ids, selected, tab, LiveValue(true, null), token) { draft, set -> LiveEditor(draft, set, offer, areas, api) }
            }
            VoiceTab.Files -> {
                LaunchedEffect(models, ids) { models.tools.load(ids) }
                AreaEditor(models.tools, ids, selected, tab, BotTools(transcription = true, translation = false), token) { draft, set ->
                    ToolsEditor(draft, set, areas.translation == true)
                }
            }
        }
    }
    }
}

/** The draft of one area for All or one Bot, with save, apply to all and undo, and what went wrong in words. */
@Composable
private fun <T> AreaEditor(
    model: BotVoiceAreaModel<T>,
    bots: List<String>,
    selected: String?,
    tab: VoiceTab,
    start: T,
    token: String,
    after: (@Composable (T) -> Unit)? = null,
    editor: @Composable (T, (T) -> Unit) -> Unit,
) {
    val scope = rememberCoroutineScope()
    val shown = selected?.let { model.views[it] }
    var draft by remember(selected, shown) { mutableStateOf(shown?.value ?: start) }
    if (selected != null && shown == null) {
        Text(stringResource(if (model.problem == BotVoiceAreaModel.Problem.Read) R.string.mexerica_bot_voice_problem_read
            else R.string.mexerica_voice_keys_loading), style = MaterialTheme.typography.bodySmall,
            modifier = Modifier.testTag("mexerica-bot-voice-unread"))
        if (model.problem == BotVoiceAreaModel.Problem.Read) TextButton(onClick = { scope.launch { model.load(bots) } }) { Text(stringResource(R.string.try_again)) }
        return
    }
    if (shown != null) Text(stringResource(if (shown.inherited) R.string.mexerica_bot_voice_inherited else R.string.mexerica_bot_voice_custom),
        style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = Modifier.testTag("mexerica-bot-voice-state"))
    editor(draft) { draft = it }
    fun remembered() = model.views.forEach { (id, view) -> BotVoiceViews.remember(token, BotVoiceTarget(id, model.teamId), view) }
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
        if (selected == null) {
            Button(enabled = !model.busy && model.views.isNotEmpty(), onClick = { scope.launch { model.saveAll(bots, draft); remembered() } },
                modifier = Modifier.testTag("mexerica-bot-voice-apply")) { Text(stringResource(R.string.mexerica_bot_voice_apply_all)) }
        } else {
            Button(enabled = !model.busy && draft != shown?.value, onClick = { scope.launch { model.save(selected, draft); remembered() } },
                modifier = Modifier.testTag("mexerica-bot-voice-save")) { Text(stringResource(R.string.mexerica_bot_voice_save)) }
            if (shown?.inherited == false) TextButton(enabled = !model.busy, onClick = { scope.launch { model.save(selected, null); remembered() } },
                modifier = Modifier.testTag("mexerica-bot-voice-reset")) { Text(stringResource(R.string.mexerica_bot_voice_reset)) }
        }
        if (model.undo.isNotEmpty()) TextButton(enabled = !model.busy, onClick = { scope.launch { model.undoLast(); remembered() } },
            modifier = Modifier.testTag("mexerica-bot-voice-undo")) { Text(stringResource(R.string.mexerica_bot_voice_undo)) }
    }
    if (selected == null) Text(stringResource(R.string.mexerica_bot_voice_apply_help, bots.size, stringResource(tab.title)),
        style = MaterialTheme.typography.bodySmall)
    if (model.missed.isNotEmpty()) Text(stringResource(R.string.mexerica_bot_voice_missed, model.missed.size),
        color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall, modifier = Modifier.testTag("mexerica-bot-voice-missed"))
    model.problem?.let { problem ->
        Text(stringResource(when (problem) {
            BotVoiceAreaModel.Problem.Read -> R.string.mexerica_bot_voice_problem_read
            BotVoiceAreaModel.Problem.Conflict -> R.string.mexerica_bot_voice_problem_conflict
            BotVoiceAreaModel.Problem.KeyMissing -> R.string.mexerica_bot_voice_problem_key
            BotVoiceAreaModel.Problem.Invalid -> R.string.mexerica_bot_voice_problem_invalid
            BotVoiceAreaModel.Problem.Gone -> R.string.mexerica_bot_voice_problem_gone
            BotVoiceAreaModel.Problem.Failed -> R.string.mexerica_bot_voice_problem_failed
            else -> reserveProblem(problem)
        }), color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall,
            modifier = Modifier.testTag("mexerica-bot-voice-problem"))
    }
    if (model.reserveNotRestored) Text(stringResource(R.string.mexerica_voice_reserve_undo_note), style = MaterialTheme.typography.bodySmall,
        modifier = Modifier.testTag("mexerica-voice-reserve-undo-note"))
    after?.invoke(draft)
}

/**
 * The reading reserve of one Bot or of All, saved apart from its voice and only after it: one Bot from the revision
 * shown, All in one batch where a Bot with another main voice fails alone. Turning it off never asks for an acceptance.
 */
@Composable
private fun BotReadReserve(
    model: BotVoiceAreaModel<ReadAloudValue>, bots: List<AgentConversation>, selected: String?, draft: ReadAloudValue,
    reserve: ReserveOffer, areas: BotVoiceAreasOffer, api: VoiceApi, token: String,
) {
    val scope = rememberCoroutineScope()
    val unnamed = stringResource(R.string.mexerica_bot_voice_unnamed)
    fun name(bot: AgentConversation) = bot.title.ifBlank { unnamed }
    fun remembered() = model.views.forEach { (id, view) -> BotVoiceViews.remember(token, BotVoiceTarget(id, model.teamId), view) }
    fun primary(value: ReadAloudValue) = (value.choice as? ReadChoice.Cloud)?.provider?.takeIf { value.enabled }
    if (selected != null) {
        val shown = model.views[selected] ?: return
        val main = primary(shown.value)?.takeIf(reserve.primary::contains)
        if (main == null && shown.reserve == null) return
        ReserveBox("bot") {
            val off = shown.reserve?.let { { scope.launch { model.saveReserve(selected, null); remembered() }; Unit } }
            if (main == null || draft != shown.value) {
                ReserveStatus(main, shown.reserve)
                if (main != null) Text(stringResource(R.string.mexerica_voice_reserve_save_first), style = MaterialTheme.typography.bodySmall,
                    modifier = Modifier.testTag("mexerica-voice-reserve-save-first"))
                if (off != null) TextButton(enabled = !model.busy, onClick = off, modifier = Modifier.testTag("mexerica-voice-reserve-off")) {
                    Text(stringResource(R.string.mexerica_voice_reserve_turn_off))
                }
                return@ReserveBox
            }
            ReadReserveEditor(main, reserve, shown.reserve, model.busy, api, areas, bots.filter { it.sessionId == selected }.map(::name),
                onActivate = { scope.launch { model.saveReserve(selected, it); remembered() } }, onTurnOff = off)
        }
        return
    }
    val ids = bots.map { it.sessionId }
    val main = primary(draft)?.takeIf(reserve.primary::contains)
    val any = model.views.values.any { it.reserve != null }
    if (main == null && !any) return
    ReserveBox("bots") {
        val off = if (any) { { scope.launch { model.saveAllReserve(ids, null); remembered() }; Unit } } else null
        if (main == null) {
            TextButton(enabled = !model.busy, onClick = off!!, modifier = Modifier.testTag("mexerica-voice-reserve-off")) { Text(stringResource(R.string.mexerica_voice_reserve_turn_off)) }
            return@ReserveBox
        }
        Text(stringResource(R.string.mexerica_voice_reserve_all_help, VoiceKey.NAMES[main] ?: main), style = MaterialTheme.typography.bodySmall,
            modifier = Modifier.testTag("mexerica-voice-reserve-all-help"))
        ReadReserveEditor(main, reserve, null, model.busy, api, areas, bots.map(::name), status = false,
            onActivate = { scope.launch { model.saveAllReserve(ids, it); remembered() } }, onTurnOff = off)
    }
}

private const val ACCOUNT = "account"

/** Reading: on or off, then who reads (the account's choice, this phone, or a connected provider) and its options. */
@Composable
private fun ReadEditor(draft: ReadAloudValue, set: (ReadAloudValue) -> Unit, offer: VoiceCapabilities, areas: BotVoiceAreasOffer, api: VoiceApi) {
    SwitchRow(stringResource(R.string.mexerica_bot_voice_read_enabled), stringResource(R.string.mexerica_bot_voice_read_help),
        draft.enabled, true, "mexerica-bot-voice-read-enabled") { set(draft.copy(enabled = it)) }
    if (!draft.enabled) return
    var catalog by remember(api) { mutableStateOf<Map<String, SpeechVoiceOffer>?>(null) }
    LaunchedEffect(api) { if (offer.speechVoices.isNotEmpty()) catalog = runCatching { api.speechVoices() }.getOrNull() }
    val connected = offer.tts.filter { provider -> VoiceOffer.keys.any { it.provider == provider && it.working } && catalog?.containsKey(provider) == true }
    val choice = draft.choice
    val current = when (choice) { null -> ACCOUNT; is ReadChoice.Device -> ReadAloudText.DEVICE; is ReadChoice.Cloud -> choice.provider }
    val sources = listOf(ACCOUNT, ReadAloudText.DEVICE) + connected + listOfNotNull(current.takeIf { it !in connected && it != ACCOUNT && it != ReadAloudText.DEVICE })
    val accountLabel = stringResource(R.string.mexerica_bot_voice_account)
    val deviceLabel = stringResource(R.string.mexerica_voice_read_device)
    Choice(R.string.mexerica_bot_voice_source, current, sources, { when (it) { ACCOUNT -> accountLabel; ReadAloudText.DEVICE -> deviceLabel; else -> VoiceKey.NAMES[it] ?: it } },
        true, "mexerica-bot-voice-read-source") { picked ->
        set(draft.copy(choice = when (picked) {
            ACCOUNT -> null
            ReadAloudText.DEVICE -> ReadChoice.Device()
            else -> catalog?.get(picked)?.chosen?.let { ReadChoice.Cloud(picked, it.model, it.voice) } ?: return@Choice
        }))
    }
    if (offer.tts.any { it !in connected }) Text(stringResource(R.string.mexerica_bot_voice_connect_hint), style = MaterialTheme.typography.bodySmall)
    when (choice) {
        null -> Text(stringResource(R.string.mexerica_bot_voice_cost_account), style = MaterialTheme.typography.bodySmall)
        is ReadChoice.Device -> {
            Text(stringResource(R.string.mexerica_bot_voice_cost_device), style = MaterialTheme.typography.bodySmall)
            ReadPreview(null, choice)
        }
        is ReadChoice.Cloud -> {
            val list = catalog?.get(choice.provider)
            if (list != null && list.models.size > 1) Choice(R.string.mexerica_voice_model, choice.model.orEmpty(), list.models, { it }, true, "mexerica-bot-voice-read-model") {
                set(draft.copy(choice = choice.copy(model = it, tuning = null)))
            }
            if (list != null) Choice(R.string.mexerica_voice_voice, choice.voice, list.voices, SpeechVoices::label, true, "mexerica-bot-voice-read-voice") {
                set(draft.copy(choice = choice.copy(voice = it)))
            }
            Tuning(areas.controls(BotVoiceArea.ReadAloud, choice.provider, choice.model), choice.tuning ?: ReadTuning()) {
                set(draft.copy(choice = choice.copy(tuning = it.takeUnless(ReadTuning::empty))))
            }
            Text(stringResource(R.string.mexerica_bot_voice_cost_cloud, VoiceKey.NAMES[choice.provider] ?: choice.provider), style = MaterialTheme.typography.bodySmall,
                modifier = Modifier.testTag("mexerica-bot-voice-cost"))
            ReadPreview(api, choice)
        }
    }
}

/** The announced controls only, each as a slider or a few named values. */
@Composable
internal fun Tuning(controls: Map<String, VoiceControl>, tuning: ReadTuning, set: (ReadTuning) -> Unit) {
    controls.forEach { (key, control) ->
        when (control) {
            is VoiceControl.Range -> {
                val value = (tuning.number(key) ?: if (key == "speed") 1.0 else (control.min + control.max) / 2).coerceIn(control.min, control.max)
                Text(stringResource(tuningLabel(key)) + " · " + "%.2f".format(value), style = MaterialTheme.typography.bodyMedium)
                val steps = (((control.max - control.min) / control.step).toInt() - 1).coerceIn(0, 200)
                Slider(value = value.toFloat(), onValueChange = { set(tuning.with(key, it.toDouble())) },
                    valueRange = control.min.toFloat()..control.max.toFloat(), steps = steps,
                    modifier = Modifier.testTag("mexerica-bot-voice-tuning-$key"))
            }
            is VoiceControl.Values -> {
                val now = (if (key == "tone") tuning.tone else tuning.pace) ?: control.values.first()
                val labels = control.values.associateWith { stringResource(wordLabel(it)) }
                Choice(tuningLabel(key), now, control.values, { labels[it] ?: it }, true, "mexerica-bot-voice-tuning-$key") {
                    set(if (key == "tone") tuning.copy(tone = it) else tuning.copy(pace = it))
                }
            }
        }
    }
}

private fun tuningLabel(key: String) = when (key) {
    "speed" -> R.string.mexerica_bot_voice_speed
    "stability" -> R.string.mexerica_bot_voice_stability
    "similarity" -> R.string.mexerica_bot_voice_similarity
    "styleExaggeration" -> R.string.mexerica_bot_voice_style
    "tone" -> R.string.mexerica_bot_voice_tone
    else -> R.string.mexerica_bot_voice_pace
}

internal fun wordLabel(word: String) = when (word) {
    "calm" -> R.string.mexerica_bot_voice_tone_calm
    "animated" -> R.string.mexerica_bot_voice_tone_animated
    "formal" -> R.string.mexerica_bot_voice_tone_formal
    "slow" -> R.string.mexerica_bot_voice_pace_slow
    "normal" -> R.string.mexerica_bot_voice_pace_normal
    "fast" -> R.string.mexerica_bot_voice_pace_fast
    else -> R.string.mexerica_bot_voice_tone_natural
}

private const val PREVIEW = "bot-voice-preview"

/**
 * Hear the choice before saving: a phone voice plays here; a provider's is asked for only on this tap, billed to
 * the person's own key, with a fixed sentence in the app's language.
 */
@Composable
internal fun ReadPreview(api: VoiceApi?, choice: ReadChoice, tag: String = "mexerica-bot-voice-preview") {
    val context = LocalContext.current
    val session = LocalAuthSession.current
    val language = LocalConfiguration.current.locales[0].toLanguageTag()
    val phrase = stringResource(R.string.mexerica_voice_preview_text)
    val scope = rememberCoroutineScope()
    var playing by remember { mutableStateOf<Job?>(null) }
    var failed by remember(choice) { mutableStateOf(false) }
    DisposableEffect(choice) { onDispose { playing?.cancel(); if (ReadAloud.readingId == PREVIEW) ReadAloud.stop() } }
    val busy = playing?.isActive == true || ReadAloud.readingId == PREVIEW
    OutlinedButton(modifier = Modifier.testTag(tag), onClick = {
        failed = false
        if (busy) { playing?.cancel(); playing = null; ReadAloud.stop(); return@OutlinedButton }
        when (choice) {
            is ReadChoice.Device -> ReadAloud.toggle(context, PREVIEW, phrase, session, bot = BotReader.Device(choice.voice)) { failed = true }
            is ReadChoice.Cloud -> playing = scope.launch {
                val mine = coroutineContext.job
                LivePreviewTurn.start(mine)
                try {
                    playFromMemory(api!!.speechPreview(choice, language))
                } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (_: Exception) {
                    failed = true
                } finally { playing = null; LivePreviewTurn.ended(mine) }
            }
        }
    }) { Text(stringResource(if (busy) R.string.mexerica_voice_preview_stop else R.string.mexerica_voice_preview)) }
    if (failed) Text(stringResource(R.string.mexerica_voice_preview_failed), color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
}

/** Live conversation: on or off, the account's choice or a connected provider, its model, voice, guidance and silence. */
@Composable
private fun LiveEditor(draft: LiveValue, set: (LiveValue) -> Unit, offer: VoiceCapabilities, areas: BotVoiceAreasOffer, api: VoiceApi) {
    SwitchRow(stringResource(R.string.mexerica_bot_voice_live_enabled), stringResource(R.string.mexerica_bot_voice_live_help),
        draft.enabled, true, "mexerica-bot-voice-live-enabled") { set(draft.copy(enabled = it)) }
    val relay = offer.relay
    if (!draft.enabled || relay == null) return
    val usable = LiveCallChoice.usable(offer, VoiceOffer.keys)
    val choice = draft.choice
    val current = choice?.provider ?: ACCOUNT
    val accountLabel = stringResource(R.string.mexerica_bot_voice_account)
    var problem by remember { mutableStateOf<LiveCallProblem?>(null) }
    Choice(R.string.mexerica_bot_voice_source, current, listOf(ACCOUNT) + usable + listOfNotNull(choice?.provider?.takeIf { it !in usable }),
        { if (it == ACCOUNT) accountLabel else VoiceKey.NAMES[it] ?: it }, true, "mexerica-bot-voice-live-source") { picked ->
        if (picked == ACCOUNT) set(draft.copy(choice = null))
        else set(draft.copy(choice = LiveVoiceChoice(picked, "", "")))
    }
    if (relay.providers.any { it !in usable }) Text(stringResource(R.string.mexerica_bot_voice_connect_hint), style = MaterialTheme.typography.bodySmall)
    if (choice != null && choice.provider in usable) {
        var options by remember(choice.provider) { mutableStateOf<LiveCallOptions?>(null) }
        LaunchedEffect(choice.provider) {
            runCatching { api.liveOptions(choice.provider) }.onSuccess { options = it; problem = null }
                .onFailure { if (it is kotlinx.coroutines.CancellationException) throw it; problem = LiveCallProblem.of(it) }
        }
        val loaded = options
        if (loaded != null) {
            val model = loaded.model(choice.model.ifEmpty { null })
            val voice = loaded.voice(choice.voice.ifEmpty { null })
            if (model != choice.model || voice != choice.voice) LaunchedEffect(model, voice) { set(draft.copy(choice = choice.copy(model = model, voice = voice))) }
            Choice(R.string.mexerica_live_model, model, loaded.models, { it }, true, "mexerica-bot-voice-live-model") { set(draft.copy(choice = choice.copy(model = it))) }
            Choice(R.string.mexerica_live_voice, voice, loaded.voices, SpeechVoices::label, true, "mexerica-bot-voice-live-voice") { set(draft.copy(choice = choice.copy(voice = it))) }
            val controls = areas.controls(BotVoiceArea.Live, choice.provider, model)
            Tuning(controls.filterKeys { it == "tone" || it == "pace" }, ReadTuning(tone = choice.tone, pace = choice.pace)) {
                set(draft.copy(choice = choice.copy(tone = it.tone, pace = it.pace)))
            }
            LivePreview(api, choice.copy(model = model, voice = voice)) { problem = it }
        }
    }
    if (relay.silenceChoices.isNotEmpty()) {
        val standard = stringResource(R.string.mexerica_bot_voice_silence_default)
        val values = listOf("") + relay.silenceChoices.map(Int::toString)
        val seconds = stringResource(R.string.mexerica_bot_voice_seconds)
        Choice(R.string.mexerica_bot_voice_silence, draft.silenceSeconds?.toString().orEmpty(), values, { if (it.isEmpty()) standard else "$it $seconds" },
            true, "mexerica-bot-voice-live-silence") { set(draft.copy(silenceSeconds = it.toIntOrNull())) }
    }
    Text(stringResource(R.string.mexerica_bot_voice_cost_live), style = MaterialTheme.typography.bodySmall, modifier = Modifier.testTag("mexerica-bot-voice-cost"))
    problem?.let { Text(stringResource(R.string.mexerica_voice_preview_failed), color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall) }
}

@Composable
private fun LivePreview(api: VoiceApi, choice: LiveVoiceChoice, onProblem: (LiveCallProblem?) -> Unit) {
    val language = LocalConfiguration.current.locales[0].toLanguageTag()
    val scope = rememberCoroutineScope()
    var playing by remember { mutableStateOf<Job?>(null) }
    DisposableEffect(choice) { onDispose { playing?.cancel() } }
    val busy = playing?.isActive == true
    OutlinedButton(modifier = Modifier.testTag("mexerica-bot-voice-live-preview"), onClick = {
        playing?.cancel()
        if (busy) { playing = null; return@OutlinedButton }
        onProblem(null)
        playing = scope.launch {
            val mine = coroutineContext.job
            LivePreviewTurn.start(mine)
            try {
                playFromMemory(api.livePreview(choice.provider, choice.model, choice.voice, language, choice.tone, choice.pace))
            } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) {
                onProblem(LiveCallProblem.of(e))
            } finally { playing = null; LivePreviewTurn.ended(mine) }
        }
    }) { Text(stringResource(if (busy) R.string.mexerica_live_preview_stop else R.string.mexerica_live_preview)) }
}

/** The Bot's transcription and translation tools: used in its chats when asked, nothing is processed here. */
@Composable
private fun ToolsEditor(draft: BotTools, set: (BotTools) -> Unit, translation: Boolean) {
    SwitchRow(stringResource(R.string.mexerica_bot_tools_transcription), null, draft.transcription, true, "mexerica-bot-voice-transcription") {
        set(draft.copy(transcription = it))
    }
    if (translation) SwitchRow(stringResource(R.string.mexerica_bot_tools_translation), null, draft.translation, true, "mexerica-bot-voice-translation") {
        set(draft.copy(translation = it))
    }
    Text(stringResource(R.string.mexerica_bot_voice_tools_help), style = MaterialTheme.typography.bodySmall)
    Text(stringResource(R.string.mexerica_bot_voice_tools_privacy), style = MaterialTheme.typography.bodySmall, modifier = Modifier.testTag("mexerica-bot-voice-cost"))
}
