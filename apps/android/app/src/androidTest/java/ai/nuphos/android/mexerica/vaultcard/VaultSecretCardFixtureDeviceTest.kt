package ai.nuphos.android.mexerica.vaultcard

import ai.nuphos.android.NuphosApplication
import ai.nuphos.android.data.Http
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.model.AgentConversationDetail
import ai.nuphos.android.mexerica.vaulttrust.PrefsTrustStore
import ai.nuphos.android.mexerica.vaulttrust.VaultTrust
import ai.nuphos.android.model.InputRequest
import ai.nuphos.android.model.NuphosUser
import ai.nuphos.android.session.AiAccess
import ai.nuphos.android.session.AgentStore
import ai.nuphos.android.session.AuthSession
import ai.nuphos.android.session.BotQuestion
import ai.nuphos.android.ui.LocalAgentStore
import ai.nuphos.android.ui.LocalAuthSession
import ai.nuphos.android.ui.chats.BotQuestionCard
import ai.nuphos.android.ui.theme.NuphosTheme
import ai.nuphos.android.vault.VaultCrypto
import ai.nuphos.android.vault.VaultKeys
import android.content.res.Configuration
import android.graphics.Bitmap
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Surface
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalResources
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.unit.dp
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.util.Locale
import java.util.concurrent.CopyOnWriteArrayList

/**
 * MEP-529: a secret the server marks for the Vault is sealed on the phone for the computer the Bot runs on and
 * saved to the Vault; the server sees only ciphertext and the chat only the name. Synthetic conversation,
 * intercepted network. `-e fixtureLocale pt-BR` draws it in that language for the screenshots.
 */
@RunWith(AndroidJUnit4::class)
class VaultSecretCardFixtureDeviceTest {
    @get:Rule val compose = createComposeRule()

    private val token = "fixture-vault-card"
    private val computer = VaultCrypto.generateDeviceKey()
    private val requests = CopyOnWriteArrayList<Pair<Request, String>>()
    private val originals = mutableMapOf<String, OkHttpClient>()
    private var savedAccess: Any? = null
    private var items = """{"items":[]}"""

    @Suppress("UNCHECKED_CAST") private fun access() =
        AiAccess.javaClass.getDeclaredField("state").also { it.isAccessible = true }.get(AiAccess) as MutableState<Any?>

    @Before fun intercept() {
        InstrumentationRegistry.getInstrumentation().runOnMainSync {
            savedAccess = access().value
            AiAccess.activate(token); AiAccess.grant(token)
        }
        val devices = """{"devices":[
            {"id":"vd-mac","name":"Studio Mac","publicKey":"${VaultCrypto.b64(computer.publicKey)}","state":"enrolled",
             "computerLink":{"userId":"u1","deviceId":"dev-a"}},
            {"id":"vd-pending","name":"Old laptop","publicKey":"${VaultCrypto.b64(VaultCrypto.generateDeviceKey().publicKey)}","state":"pending",
             "computerLink":{"userId":"u1","deviceId":"dev-a"}}]}"""
        val client = OkHttpClient.Builder().addInterceptor { chain ->
            val req = chain.request()
            val buffer = okio.Buffer(); req.body?.writeTo(buffer)
            val body = buffer.readUtf8()
            requests += req to body
            var media = Http.jsonMedia
            val path = req.url.encodedPath
            val text = when {
                path == "/agent/conversations/agent-ops" -> Http.json.encodeToString(AgentConversationDetail.serializer(),
                    AgentConversationDetail(title = "Release ops", readOnly = false, isOwner = true, runtimeId = "local_u1_dev-a_claude"))
                path == "/vault/devices" -> devices
                path == "/vault/items" -> items
                path == "/agent/chat" -> {
                    media = "text/event-stream".toMediaType()
                    listOf("{\"type\":\"start\",\"messageId\":\"reply\"}", "{\"type\":\"atlas-turn-complete\"}", "{\"type\":\"atlas-stream-done\"}")
                        .joinToString("") { "data: $it\n\n" }
                }
                else -> "{}"
            }
            Response.Builder().request(req).protocol(Protocol.HTTP_1_1).code(200).message("fixture")
                .header("Content-Type", media.toString()).body(text.toResponseBody(media)).build()
        }.build()
        for (name in listOf("client", "chatClient")) {
            val field = Http::class.java.getDeclaredField(name).also { it.isAccessible = true }
            originals[name] = field.get(null) as OkHttpClient; field.set(null, client)
        }
    }

    @After fun restore() {
        originals.forEach { (name, value) -> Http::class.java.getDeclaredField(name).also { it.isAccessible = true }.set(null, value) }
        InstrumentationRegistry.getInstrumentation().runOnMainSync { access().value = savedAccess }
        VaultKeys(app, NuphosUser.preview.id).forget()
        trust().forgetAll()
    }

    private val app get() = InstrumentationRegistry.getInstrumentation().targetContext.applicationContext as NuphosApplication
    private fun trust() = VaultTrust(PrefsTrustStore(app, NuphosUser.preview.id))

    /** This phone is in the Vault and its person compared the computer's code here (MEP-658). */
    private fun confirmComputer() {
        VaultKeys(app, NuphosUser.preview.id)
            .store("vd-phone", VaultCrypto.b64(VaultCrypto.generateDeviceKey().publicKey), ByteArray(0))
        trust().trust(VaultTrust.printOf(VaultCrypto.b64(computer.publicKey)), "vd-mac")
    }

    private val question = BotQuestion("agent-ops", "Release ops", Http.json.decodeFromString<InputRequest>(
        """{"id":"q-key","category":"credential","question":"Needed to publish the release notes","secretName":"OPENAI_API_KEY",
           "secretDestination":"vault"}"""))

    private fun render() {
        confirmComputer()
        val auth = AuthSession(app, app.tokenStore)
        AuthSession::class.java.getDeclaredField("token").also { it.isAccessible = true }.set(auth, token)
        @Suppress("UNCHECKED_CAST") (AuthSession::class.java.getDeclaredField("state\$delegate").also { it.isAccessible = true }
            .get(auth) as MutableState<Any>).value = AuthSession.State.SignedIn(NuphosUser.preview)
        val tag = InstrumentationRegistry.getArguments().getString("fixtureLocale")
        val dark = InstrumentationRegistry.getArguments().getString("fixtureDark") == "true"
        compose.setContent {
            val base = LocalContext.current
            val configuration = LocalConfiguration.current
            val context = remember(tag) {
                if (tag == null) base else base.createConfigurationContext(Configuration(configuration)
                    .apply { setLocale(Locale.forLanguageTag(tag)) })
            }
            val store = remember { AgentStore(token, base) }
            CompositionLocalProvider(LocalContext provides context, LocalResources provides context.resources,
                LocalConfiguration provides context.resources.configuration) {
                NuphosTheme(darkTheme = dark) { Surface(Modifier.fillMaxSize()) {
                    CompositionLocalProvider(LocalAgentStore provides store, LocalAuthSession provides auth) {
                        Column(Modifier.fillMaxSize().padding(16.dp)) {
                            BotQuestionCard(question, onOpen = {}, onConnect = {}, onAnswer = {}, answersInPlace = true)
                        }
                    }
                } }
            }
        }
    }

    private fun shows(tag: String) = compose.onAllNodesWithTag(tag).fetchSemanticsNodes().isNotEmpty()
    private fun saveEnabled() = compose.onAllNodes(hasTestTag("vault-secret-save:q-key") and isEnabled()).fetchSemanticsNodes().isNotEmpty()

    @Test fun aNewSecretIsSealedForTheBotsComputerAndOnlyItsNameIsSent() {
        val value = "sk-fixture-vault-value"
        render()
        compose.waitUntil(15_000) { shows("vault-secret-value:q-key") }
        compose.waitUntil(15_000) { requests.any { it.first.url.encodedPath == "/vault/items" } }
        compose.waitForIdle()
        capture("vault-card")
        compose.onNodeWithTag("secret-value:q-key").assertDoesNotExist()
        compose.onNodeWithTag("vault-secret-value:q-key").performTextInput(value)
        compose.waitUntil(5_000) { saveEnabled() }
        capture("vault-card-typed")
        compose.onNodeWithTag("vault-secret-save:q-key").performClick()
        compose.waitUntil(15_000) { requests.any { it.first.url.encodedPath == "/agent/chat" } }
        compose.waitForIdle()
        capture("vault-card-saved")

        // The value never leaves the phone: no request carries it, and no file is written on the runtime.
        assertFalse(requests.any { it.second.contains(value) || it.first.url.toString().contains(value) })
        assertFalse(requests.any { it.first.url.encodedPath.endsWith("/secrets") })
        val put = requests.single { it.first.method == "PUT" && it.first.url.encodedPath == "/vault/items/OPENAI_API_KEY" }
        val body = JsonValue.parse(put.second)!!
        val keys = body["keys"]?.arrayValue.orEmpty()
        assertEquals(listOf("vd-mac"), keys.map { it["deviceId"]?.stringValue })
        assertEquals(JsonValue.Null, body["updatedAt"])
        assertEquals(value, VaultCrypto.openWith("OPENAI_API_KEY", body["ciphertext"]!!.stringValue!!,
            keys[0]["wrapped"]!!.stringValue!!, computer.privateKey).decodeToString())
        assert(requests.any { it.first.url.encodedPath.endsWith("/decisions/q-key/resolve") })
        assert(requests.single { it.first.url.encodedPath == "/agent/chat" }.second.contains("OPENAI_API_KEY saved to the Vault"))
    }

    @Test fun anExistingNameIsReplacedOnItsOwnDevices() {
        items = """{"items":[{"name":"OPENAI_API_KEY","updatedAt":"2026-12-01T10:00:00.000Z","deviceIds":["vd-mac"]}]}"""
        render()
        compose.waitUntil(15_000) { shows("vault-secret-value:q-key") }
        compose.waitUntil(15_000) { requests.any { it.first.url.encodedPath == "/vault/items" } }
        compose.waitForIdle()
        compose.onNodeWithTag("vault-secret-value:q-key").performTextInput("sk-new")
        compose.waitUntil(5_000) { saveEnabled() }
        capture("vault-card-replace")
        compose.onNodeWithTag("vault-secret-save:q-key").performClick()
        compose.waitUntil(15_000) { requests.any { it.first.method == "PUT" } }
        val put = JsonValue.parse(requests.single { it.first.method == "PUT" }.second)!!
        assertEquals("2026-12-01T10:00:00.000Z", put["updatedAt"]?.stringValue)
    }

    /** Saved under the app's files, `mep-529/`, for the screenshots. */
    private fun capture(name: String) {
        compose.waitForIdle()
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val suffix = InstrumentationRegistry.getArguments().getString("fixtureLocale")?.let { "-$it" }.orEmpty()
        val directory = File(context.getExternalFilesDir(null), "mep-529").apply { mkdirs() }
        val bitmap = InstrumentationRegistry.getInstrumentation().uiAutomation.takeScreenshot() ?: error("Screenshot unavailable")
        File(directory, "$name$suffix.png").outputStream().use { check(bitmap.compress(Bitmap.CompressFormat.PNG, 100, it)) }
    }
}
