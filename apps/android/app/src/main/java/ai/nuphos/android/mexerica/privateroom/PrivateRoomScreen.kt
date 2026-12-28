package ai.nuphos.android.mexerica.privateroom

import android.os.Build
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalResources
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import ai.nuphos.android.R
import ai.nuphos.android.model.AgentConversation
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.nio.charset.StandardCharsets
import java.security.SecureRandom
import java.util.Base64
import java.util.UUID

data class PrivateRoomMessage(val seq: Long, val text: String, val mine: Boolean)

/**
 * Minimal private-room flow (MEP-396, Android pilot): pick a Bot, generate the
 * room key, wrap it for this device and for the Bot computer's vault device,
 * create the room, then seal/open text only. Plaintext lives only in memory
 * and on screen — never logged, persisted or sent as a notification preview.
 * The warning is shown before the first message.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PrivateRoomSheet(
    token: String,
    ownerId: String,
    bots: List<AgentConversation>,
    onDismiss: () -> Unit,
    onOpenedRoom: (String) -> Unit = {},
) {
    val context = LocalContext.current
    val resources = LocalResources.current
    val scope = rememberCoroutineScope()
    val api = remember(token) { PrivateRoomApi(token) }
    val deviceKey = remember(context) { PrivateRoomDeviceKey(context) }
    var phase by remember { mutableStateOf("choose") }
    var error by remember { mutableStateOf<String?>(null) }
    var roomId by remember { mutableStateOf<String?>(null) }
    var roomKey by remember { mutableStateOf<ByteArray?>(null) }
    var deviceId by remember { mutableStateOf<String?>(null) }
    var messages by remember { mutableStateOf<List<PrivateRoomMessage>>(emptyList()) }
    var lastSeq by remember { mutableStateOf(0L) }
    var draft by remember { mutableStateOf("") }
    var warned by remember { mutableStateOf(false) }
    var pendingBot by remember { mutableStateOf<AgentConversation?>(null) }
    var pendingHost by remember { mutableStateOf<VaultDeviceRow?>(null) }
    var pendingHostFingerprint by remember { mutableStateOf("") }
    var pendingPrivateKey by remember { mutableStateOf<ByteArray?>(null) }

    fun fail(message: String) { error = message; phase = "choose" }

    suspend fun ensureMyDevice(): Pair<String, ByteArray> {
        val (storedId, privateKey) = deviceKey.loadOrCreate()
        val publicRaw = deviceKey.publicKeyRaw(privateKey)
        val remote = api.vaultDevices()
        val mine = storedId?.let { id -> remote.firstOrNull { it.id == id } }
        if (mine != null) {
            deviceId = mine.id
            return mine.id to privateKey
        }
        val registered = api.registerVaultDevice(privateRoomDeviceName(), publicRaw)
        deviceKey.saveDeviceId(registered.id)
        deviceId = registered.id
        return registered.id to privateKey
    }

    fun createRoomWithHost(bot: AgentConversation, botDevice: VaultDeviceRow, privateKey: ByteArray) {
        val myId = deviceId ?: return
        scope.launch {
            phase = "working"
            error = null
            try {
                // Canonical v2: the client-generated roomId uuid is the vault
                // name binding both the wrapped key and every packet (AAD).
                val newRoomId = UUID.randomUUID().toString()
                val key = ByteArray(32).also { SecureRandom().nextBytes(it) }
                val wraps = withContext(Dispatchers.IO) {
                    listOf(
                        myId to VaultCrypto.wrap(key, newRoomId, VaultCrypto.publicKeyFromPrivate(privateKey)),
                        botDevice.id to VaultCrypto.wrap(key, newRoomId, Base64.getDecoder().decode(botDevice.publicKey)),
                    )
                }
                val created = api.createRoom(newRoomId, bot.sessionId, botDevice.id, wraps)
                check(created.roomId == newRoomId) { "server returned a different roomId" }
                roomId = created.roomId
                roomKey = key
                onOpenedRoom(created.roomId)
                phase = "warn"
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                fail(resources.getString(R.string.mexerica_private_failed))
            }
        }
    }

    fun startRoom(bot: AgentConversation) {
        scope.launch {
            phase = "working"
            error = null
            try {
                val (myId, privateKey) = withContext(Dispatchers.IO) { ensureMyDevice() }
                val devices = api.vaultDevices()
                if (devices.firstOrNull { it.id == myId }?.state != "enrolled") {
                    fail(resources.getString(R.string.mexerica_private_approve_first))
                    return@launch
                }
                val host = when (val choice = chooseHostVaultDevice(devices, myId, bot.runtimeId, ownerId)) {
                    is HostChoice.Linked -> choice.device
                    is HostChoice.SingleOther -> choice.device
                    HostChoice.None -> {
                        fail(resources.getString(R.string.mexerica_private_host_ambiguous))
                        return@launch
                    }
                }
                val fingerprint = VaultCrypto.fingerprint(Base64.getDecoder().decode(host.publicKey))
                when (hostPinState(withContext(Dispatchers.IO) { deviceKey.pinnedHost() }, host.id, fingerprint)) {
                    HostPinState.Mismatch -> {
                        // The Bot computer key changed since the person pinned it: block.
                        fail(resources.getString(R.string.mexerica_private_host_pin_changed))
                        return@launch
                    }
                    HostPinState.Matches -> createRoomWithHost(bot, host, privateKey)
                    HostPinState.Unpinned -> {
                        pendingBot = bot
                        pendingHost = host
                        pendingHostFingerprint = fingerprint
                        pendingPrivateKey = privateKey
                        phase = "host-confirm"
                    }
                }
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                fail(e.message ?: resources.getString(R.string.mexerica_private_failed))
            }
        }
    }

    suspend fun pullPackets() {
        val id = roomId ?: return
        val key = roomKey ?: return
        val name = id
        val fresh = api.packetsAfter(id, lastSeq)
        if (fresh.isEmpty()) return
        val opened = withContext(Dispatchers.IO) {
            fresh.mapNotNull { packet ->
                runCatching {
                    val text = VaultCrypto.openPacket(key, name, packet.packet).toString(StandardCharsets.UTF_8)
                    PrivateRoomMessage(packet.seq, text, mine = packet.senderDeviceId == deviceId)
                }.getOrNull()
            }
        }
        messages = (messages + opened).distinctBy { it.seq }.sortedBy { it.seq }
        lastSeq = fresh.maxOf { it.seq }
    }

    fun send(text: String) {
        val id = roomId ?: return
        val key = roomKey ?: return
        val sender = deviceId ?: return
        val name = id
        val plain = text.trim()
        if (plain.isEmpty()) return
        // Each message here is an AI session of its own, so /compact is explained and never sent.
        if (ai.nuphos.android.mexerica.compact.Compact.read(plain) != null) {
            ai.nuphos.android.mexerica.compact.Compact.toast(context)(R.string.mexerica_compact_private, null)
            return
        }
        scope.launch {
            try {
                val packet = withContext(Dispatchers.IO) {
                    VaultCrypto.seal(key, name, plain.toByteArray(StandardCharsets.UTF_8))
                }
                api.sendPacket(id, sender, packet, kind = "user")
                draft = ""
                pullPackets()
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                error = e.message ?: resources.getString(R.string.mexerica_private_failed)
            }
        }
    }

    LaunchedEffect(roomId) {
        if (roomId == null) return@LaunchedEffect
        while (true) {
            runCatching { pullPackets() }
            delay(3_000)
        }
    }

    DisposableEffect(Unit) {
        onDispose {
            pendingPrivateKey?.fill(0)
            roomKey?.fill(0)
            roomKey = null
            messages = emptyList()
        }
    }

    if (phase == "host-confirm") {
        val host = pendingHost
        AlertDialog(
            onDismissRequest = onDismiss,
            title = { Text(stringResource(R.string.mexerica_private_host_confirm_title)) },
            text = {
                Text(
                    stringResource(
                        R.string.mexerica_private_host_confirm_body,
                        host?.name.orEmpty(), host?.id.orEmpty(), pendingHostFingerprint,
                    ),
                )
            },
            dismissButton = { TextButton(onClick = onDismiss) { Text(stringResource(R.string.cancel)) } },
            confirmButton = {
                TextButton(onClick = {
                    val bot = pendingBot
                    val confirmed = pendingHost
                    if (bot != null && confirmed != null) {
                        scope.launch {
                            withContext(Dispatchers.IO) { deviceKey.pinHost(confirmed.id, pendingHostFingerprint) }
                            pendingPrivateKey?.let { createRoomWithHost(bot, confirmed, it) }
                        }
                    }
                }) { Text(stringResource(R.string.mexerica_private_host_confirm_use)) }
            },
            modifier = Modifier.testTag("private-room-host-confirm"),
        )
    }

    ModalBottomSheet(onDismissRequest = onDismiss, modifier = Modifier.testTag("private-room-sheet")) {
        Column(Modifier.fillMaxWidth().padding(20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text(stringResource(R.string.mexerica_private_title), style = MaterialTheme.typography.titleLarge)
            when (phase) {
                "choose" -> {
                    if (bots.isEmpty()) Text(stringResource(R.string.mexerica_private_no_bot))
                    bots.filter { it.isBot }.forEach { bot ->
                        OutlinedButton(onClick = { startRoom(bot) }, modifier = Modifier.fillMaxWidth()) {
                            Text(bot.displayTitle)
                        }
                    }
                    error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
                    TextButton(onClick = onDismiss) { Text(stringResource(R.string.cancel)) }
                }
                "working" -> {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.Center) {
                        CircularProgressIndicator()
                    }
                    error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
                }
                "warn" -> {
                    Text(stringResource(R.string.mexerica_private_warning))
                    Text(stringResource(R.string.mexerica_private_warning_body))
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(onClick = onDismiss) { Text(stringResource(R.string.cancel)) }
                        Button(onClick = { warned = true; phase = "chat" }) {
                            Text(stringResource(R.string.mexerica_private_understand))
                        }
                    }
                }
                else -> {
                    if (!warned) Text(stringResource(R.string.mexerica_private_warning))
                    val listState = rememberLazyListState()
                    LaunchedEffect(messages.size) {
                        if (messages.isNotEmpty()) listState.animateScrollToItem(messages.lastIndex)
                    }
                    LazyColumn(Modifier.weight(1f, fill = false).fillMaxWidth().testTag("private-room-messages")) {
                        items(messages, key = { it.seq }) { message ->
                            Box(Modifier.fillMaxWidth(), contentAlignment = if (message.mine) Alignment.CenterEnd else Alignment.CenterStart) {
                                Text(message.text, modifier = Modifier.padding(8.dp))
                            }
                        }
                    }
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                        OutlinedTextField(
                            value = draft,
                            onValueChange = { draft = it },
                            modifier = Modifier.weight(1f).testTag("private-room-input"),
                            placeholder = { Text(stringResource(R.string.mexerica_private_message_hint)) },
                            singleLine = false,
                        )
                        Button(onClick = { send(draft) }, enabled = draft.isNotBlank()) {
                            Text(stringResource(R.string.send))
                        }
                    }
                    error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
                    TextButton(onClick = onDismiss) { Text(stringResource(R.string.done)) }
                }
            }
        }
    }
}

internal fun privateRoomDeviceName(): String =
    "Android ${Build.MANUFACTURER} ${Build.MODEL}".take(64)
