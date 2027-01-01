package ai.nuphos.android.mexerica.vaultentries

import ai.nuphos.android.ui.theme.NuphosTheme
import android.graphics.Bitmap
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.unit.dp
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/** The Vault's list by category. `NEW_LOOK_SHOTS_DIR` also saves it as a picture. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36], application = android.app.Application::class, qualifiers = "pt-rBR-w411dp-h1000dp-xhdpi")
class VaultListTest {
    @get:Rule val compose = createComposeRule()

    private val lines = listOf(
        VaultLine("1", "Banco", "Senha de site", VaultCategory.of("site")),
        VaultLine("2", "Roteador", "Usuário e senha", VaultCategory.of("login")),
        VaultLine("3", "Serviço de IA", "Chave de acesso", VaultCategory.of("api_key")),
        VaultLine("item:deploy-token", "deploy-token", "Usada por programas", VaultCategory.Keys),
        VaultLine("4", "Contrato social", "Documento", VaultCategory.of("document")),
        VaultLine("5", "Código do alarme", "Nota segura", VaultCategory.of("note")),
        VaultLine("6", "Fechada", "Não compartilhada com este aparelho", null),
    )
    private var selected by mutableStateOf<String?>(null)

    private fun show(dark: Boolean = false) = compose.setContent {
        NuphosTheme(darkTheme = dark) {
            Surface(Modifier.fillMaxSize().testTag("page"), color = MaterialTheme.colorScheme.background) {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    VaultList(lines, selected, { selected = it }) { Text("aberto ${it.id}") }
                    VaultSecurityRow(open = false, waiting = false) {}
                }
            }
        }
    }

    private fun shot(name: String) {
        val dir = System.getenv("NEW_LOOK_SHOTS_DIR") ?: return
        File(dir).mkdirs()
        File(dir, "$name.png").outputStream().use {
            compose.onNodeWithTag("page").captureToImage().asAndroidBitmap().compress(Bitmap.CompressFormat.PNG, 100, it)
        }
    }

    @Test fun everyTypeHasOneCategory() {
        assertEquals(EntrySchema.TYPES.sorted(), VaultCategory.entries.flatMap { it.types }.sorted())
    }

    @Test fun groupsAndFiltersByCategory() {
        show()
        shot("cofre-claro")
        compose.onNodeWithText("Senhas").assertIsDisplayed()
        // No empty group, and no filter for what is not there.
        compose.onAllNodesWithText("Dados pessoais", substring = true).assertCountEquals(0)

        compose.onNodeWithText("Chaves de acesso 2").performClick()
        compose.onNodeWithText("deploy-token").assertIsDisplayed()
        compose.onNodeWithText("Banco").assertDoesNotExist()
    }

    @Test fun searchKeepsWhatMatchesAndClears() {
        show(dark = true)
        shot("cofre-escuro")
        compose.onNode(hasSetTextAction()).performTextInput("codigo")
        compose.onNodeWithText("Código do alarme").assertIsDisplayed()
        compose.onNodeWithText("Banco").assertDoesNotExist()
        compose.onNodeWithText("Fechada").assertDoesNotExist()

        compose.onNode(hasSetTextAction()).performTextInput(" nada")
        compose.onNodeWithText("Limpar filtros").performClick()
        compose.onNodeWithText("Banco").assertIsDisplayed()
    }

    @Test fun opensOneLineInPlace() {
        show()
        compose.onNodeWithText("Banco").performClick()
        compose.onNodeWithText("aberto 1").assertIsDisplayed()
        compose.onNodeWithText("Fechada").performClick()
        compose.onNodeWithText("aberto 6").assertDoesNotExist()
        compose.onNodeWithText("Banco").performClick()
        compose.onNodeWithText("aberto 1").assertDoesNotExist()
    }

    @Test fun addingAsksForTheKindFirst() {
        var picked: VaultCategory? = null
        compose.setContent { NuphosTheme { VaultCategoryPicker(VaultCategory.entries, { picked = it }) {} } }
        compose.onNodeWithText("Nome, endereço e telefone").performClick()
        assertEquals(VaultCategory.Personal, picked)
    }
}
