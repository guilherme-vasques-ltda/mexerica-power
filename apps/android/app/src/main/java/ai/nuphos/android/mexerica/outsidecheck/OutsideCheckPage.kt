package ai.nuphos.android.mexerica.outsidecheck

import ai.nuphos.android.R
import ai.nuphos.android.mexerica.voice.VoiceKey
import ai.nuphos.android.mexerica.voice.VoiceKeyTest
import ai.nuphos.android.mexerica.voice.VoiceOffer
import ai.nuphos.android.ui.profile.PushedPage
import ai.nuphos.android.ui.theme.IosColor
import ai.nuphos.android.ui.theme.IosText
import ai.nuphos.android.ui.theme.LocalMuted
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import java.text.NumberFormat
import java.util.Currency

/** Measured in MEP-1744 for 900 texts a month: Google alone, and with OpenAI on the doubtful ones. The same as Desktop. */
private const val MONTHLY_TEXTS = 900
private const val MONTHLY_USD_GOOGLE = 0.2
private const val MONTHLY_USD_BOTH = 0.6

/** Texts a day where this server offers the check; null until it says so, and on any failure. */
@Composable
fun rememberOutsideCheckOffer(token: String?, allowed: Boolean): Int? =
    produceState<Int?>(null, token, allowed) {
        value = null
        if (token == null || !allowed) return@produceState
        value = try {
            OutsideCheckApi(token).readsPerDay()
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            null
        }
    }.value

/** Account → Hidden order check: off until the person turns it on, on their own keys. */
@Composable
fun OutsideCheckPage(token: String, readsPerDay: Int, onDismiss: () -> Unit) {
    val api = remember(token) { OutsideCheckApi(token) }
    PushedPage(stringResource(R.string.mexerica_outside_check_title), onDismiss) {
        // Voice reads the same keys, so what changes here is read again there.
        OutsideCheckContent(api, readsPerDay) { VoiceOffer.refresh(token, force = true) }
    }
}

/** What the last change said, under what the person touched: the switch, or a provider's key. */
private data class Said(val where: String, val text: Int, val good: Boolean = false)

private const val SWITCH = "switch"

@Composable
internal fun OutsideCheckContent(api: OutsideCheckApi, readsPerDay: Int, onKeysChanged: suspend () -> Unit = {}) {
    val scope = rememberCoroutineScope()
    var state by remember(api) { mutableStateOf<OutsideCheckState?>(null) }
    var failed by remember(api) { mutableStateOf(false) }
    var attempt by remember(api) { mutableIntStateOf(0) }
    var busy by remember(api) { mutableStateOf<String?>(null) }
    var said by remember(api) { mutableStateOf<Said?>(null) }
    LaunchedEffect(api, attempt) {
        failed = false
        try {
            state = api.state()
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            failed = true
        }
    }

    fun change(where: String, call: suspend () -> OutsideCheckState, after: (OutsideCheckState) -> Said? = { null }) {
        if (busy != null) return
        busy = where
        said = null
        scope.launch {
            try {
                val next = call()
                state = next
                said = after(next)
                if (where != SWITCH) onKeysChanged()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                said = Said(where, outsideCheckProblem(e))
            } finally {
                busy = null
            }
        }
    }

    Column(
        Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 20.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Note(stringResource(R.string.mexerica_outside_check_intro))
        val shown = state
        when {
            shown == null && failed -> {
                Note(stringResource(R.string.mexerica_outside_check_load_failed), MaterialTheme.colorScheme.error)
                TextButton(onClick = { attempt++ }) { Text(stringResource(R.string.try_again), color = IosColor.link) }
            }
            shown == null -> Box(Modifier.fillMaxWidth().heightIn(min = 52.dp), contentAlignment = Alignment.Center) {
                CircularProgressIndicator(Modifier.size(20.dp).testTag("outside-check-loading"), strokeWidth = 2.dp)
            }
            else -> {
                CheckCard(shown, busy != null, said?.takeIf { it.where == SWITCH }) { on -> change(SWITCH, { api.turn(on) }) }
                Note(stringResource(R.string.mexerica_outside_check_limit, NumberFormat.getIntegerInstance(locale()).format(readsPerDay)))
                OutsideCheckState.PROVIDERS.forEach { provider ->
                    KeyCard(provider, shown, busy, said?.takeIf { it.where == provider },
                        onSave = { key -> change(provider, { api.saveKey(provider, key) }) },
                        onTest = {
                            change(provider, { api.testKey(provider) }) { next ->
                                if (next.works(provider)) Said(provider, R.string.mexerica_voice_key_works, good = true) else null
                            }
                        },
                        onRemove = { change(provider, { api.removeKey(provider) }) })
                }
                Note(stringResource(R.string.mexerica_outside_check_shared_keys))
            }
        }
    }
}

@Composable
private fun CheckCard(state: OutsideCheckState, busy: Boolean, said: Said?, onChange: (Boolean) -> Unit) {
    val ready = state.works(OutsideCheckState.GOOGLE)
    val enabled = !busy && (ready || state.enabled)
    val money = NumberFormat.getCurrencyInstance(locale()).apply { currency = Currency.getInstance("USD") }
    Card {
        Row(
            Modifier.fillMaxWidth()
                .toggleable(state.enabled, enabled = enabled, role = Role.Switch, onValueChange = onChange)
                .testTag("outside-check-switch")
                .padding(horizontal = 20.dp, vertical = 14.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(stringResource(R.string.mexerica_outside_check_switch), style = IosText.body)
                if (state.enabled && state.problems.isNotEmpty()) {
                    Note(stringResource(R.string.mexerica_outside_check_stopped), IosColor.attention)
                } else {
                    Note(stringResource(R.string.mexerica_outside_check_where))
                    if (!ready) Note(stringResource(R.string.mexerica_outside_check_needs), MaterialTheme.colorScheme.onSurface)
                }
                said?.let { Note(stringResource(it.text), MaterialTheme.colorScheme.error) }
            }
            Switch(checked = state.enabled, onCheckedChange = null, enabled = enabled)
        }
        Fact(R.string.mexerica_outside_check_cost, stringResource(R.string.mexerica_outside_check_cost_help,
            money.format(MONTHLY_USD_GOOGLE), money.format(MONTHLY_USD_BOTH), NumberFormat.getIntegerInstance(locale()).format(MONTHLY_TEXTS)))
        Fact(R.string.mexerica_outside_check_found, stringResource(R.string.mexerica_outside_check_found_help))
        Fact(R.string.mexerica_outside_check_groups, stringResource(R.string.mexerica_outside_check_groups_help))
    }
}

@Composable
private fun KeyCard(
    provider: String,
    state: OutsideCheckState,
    busy: String?,
    said: Said?,
    onSave: (String) -> Unit,
    onTest: () -> Unit,
    onRemove: () -> Unit,
) {
    // Kept in memory only, and emptied when it is sent.
    var draft by remember(provider) { mutableStateOf("") }
    val uri = LocalUriHandler.current
    val google = provider == OutsideCheckState.GOOGLE
    val name = VoiceKey.NAMES.getValue(provider)
    val saved = state.key(provider)
    val problem = state.problems[provider]
    val (tag, tone) = when {
        problem != null -> R.string.mexerica_outside_check_attention to IosColor.attention
        state.works(provider) -> R.string.mexerica_outside_check_ready to IosColor.success
        google -> R.string.mexerica_outside_check_missing to IosColor.attention
        else -> R.string.mexerica_outside_check_optional to LocalMuted.current
    }
    Card(Modifier.testTag("outside-check-key-$provider")) {
        Column(Modifier.padding(horizontal = 20.dp, vertical = 14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(if (google) "$name (Gemini)" else name, Modifier.weight(1f).semantics { heading() }, style = IosText.headline)
                Text(stringResource(tag), style = IosText.caption, color = tone,
                    modifier = Modifier.background(tone.copy(alpha = 0.12f), RoundedCornerShape(6.dp)).padding(horizontal = 8.dp, vertical = 2.dp))
            }
            Note(stringResource(if (google) R.string.mexerica_outside_check_google_help else R.string.mexerica_outside_check_openai_help))
            problem?.let {
                Note(stringResource(if (it == KeyProblem.Refused) R.string.mexerica_outside_check_refused else R.string.mexerica_outside_check_no_credit, name), IosColor.attention)
            }
            saved?.let { Note(stringResource(if (it.working) R.string.mexerica_voice_key_ending else R.string.mexerica_voice_key_broken, it.last4)) }
            OutlinedTextField(
                value = draft,
                onValueChange = { draft = it },
                label = { Text(stringResource(if (saved == null) R.string.mexerica_voice_key_paste else R.string.mexerica_voice_key_replace)) },
                singleLine = true,
                visualTransformation = PasswordVisualTransformation(),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, autoCorrectEnabled = false),
                modifier = Modifier.fillMaxWidth().testTag("outside-check-draft-$provider"),
            )
            said?.let { Note(stringResource(it.text), if (it.good) IosColor.success else MaterialTheme.colorScheme.error) }
            FlowRow(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                TextButton(enabled = busy == null && draft.isNotBlank(), onClick = { val key = draft.trim(); draft = ""; onSave(key) }) {
                    Text(stringResource(R.string.mexerica_voice_key_save))
                }
                if (saved != null) {
                    TextButton(enabled = busy == null, onClick = onTest) {
                        Text(stringResource(if (busy == provider) R.string.mexerica_voice_key_testing else R.string.mexerica_voice_key_test))
                    }
                    TextButton(enabled = busy == null, onClick = onRemove) { Text(stringResource(R.string.mexerica_voice_key_remove)) }
                }
                TextButton(onClick = { uri.openUri(VoiceKey.KEY_PAGES.getValue(provider)) }) {
                    Text(stringResource(VoiceKeyTest.pageLabel(provider)), color = IosColor.link)
                }
            }
        }
    }
}

@Composable
private fun Card(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) =
    Surface(modifier, shape = RoundedCornerShape(26.dp), color = MaterialTheme.colorScheme.surface) {
        Column(Modifier.fillMaxWidth(), content = content)
    }

@Composable
private fun Fact(title: Int, help: String) {
    HorizontalDivider(Modifier.padding(horizontal = 20.dp), thickness = 0.5.dp, color = IosColor.separator)
    Column(Modifier.fillMaxWidth().semantics(mergeDescendants = true) {}.padding(horizontal = 20.dp, vertical = 14.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text(stringResource(title), style = IosText.body)
        Note(help)
    }
}

@Composable
private fun Note(text: String, color: Color = LocalMuted.current) = Text(text, style = IosText.footnote, color = color)

@Composable
private fun locale() = LocalConfiguration.current.locales[0]
