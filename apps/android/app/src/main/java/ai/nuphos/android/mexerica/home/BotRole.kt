package ai.nuphos.android.mexerica.home

import ai.nuphos.android.R
import ai.nuphos.android.model.AgentConversation
import ai.nuphos.android.session.AgentStore
import ai.nuphos.android.ui.chats.hasUnreadPosts
import ai.nuphos.android.ui.theme.IosText
import ai.nuphos.android.ui.theme.LocalMuted
import androidx.annotation.StringRes
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp

/** What a Bot does, read from its face: a Mexeriquinha is a role of the shared catalog. */
object BotRole {
    /** The role's name, or null for a Bot whose face names none (the base face, a photo, or one picked only for its looks). */
    @StringRes
    fun title(bot: AgentConversation?): Int? = bot?.takeIf { it.visualOnlyAvatar != true }?.avatar?.let(titles::get)

    /** What the list tags a Bot with: the role its owner wrote, as written; else its face's. */
    inline fun label(bot: AgentConversation?, face: (Int) -> String): String? = bot?.writtenRole ?: title(bot)?.let { face(it) }

    internal val titles: Map<String, Int> = mapOf(
        "abracai" to R.string.mexerica_role_abracai,
        "agendrica" to R.string.mexerica_role_agendrica,
        "alogoiaba" to R.string.mexerica_role_alogoiaba,
        "amazoja" to R.string.mexerica_role_amazoja,
        "anuncia" to R.string.mexerica_role_anuncia,
        "automango" to R.string.mexerica_role_automango,
        "avulsa" to R.string.mexerica_role_avulsa,
        "baiacu" to R.string.mexerica_role_baiacu,
        "bananafit" to R.string.mexerica_role_bananafit,
        "berga" to R.string.mexerica_role_berga,
        "boletinho" to R.string.mexerica_role_boletinho,
        "bolsaranja" to R.string.mexerica_role_bolsaranja,
        "brandamora" to R.string.mexerica_role_brandamora,
        "brotinho" to R.string.mexerica_role_brotinho,
        "bugerica" to R.string.mexerica_role_bugerica,
        "cacapera" to R.string.mexerica_role_cacapera,
        "cachopo" to R.string.mexerica_role_cachopo,
        "cajuca" to R.string.mexerica_role_cajuca,
        "calmaca" to R.string.mexerica_role_calmaca,
        "caquifrete" to R.string.mexerica_role_caquifrete,
        "carambolinha" to R.string.mexerica_role_carambolinha,
        "cardapinha" to R.string.mexerica_role_cardapinha,
        "carimbacaxi" to R.string.mexerica_role_carimbacaxi,
        "carreirola" to R.string.mexerica_role_carreirola,
        "cartangerina" to R.string.mexerica_role_cartangerina,
        "chacarinha" to R.string.mexerica_role_chacarinha,
        "chiperica" to R.string.mexerica_role_chiperica,
        "cifrao-azedo" to R.string.mexerica_role_cifrao_azedo,
        "clicacau" to R.string.mexerica_role_clicacau,
        "codaba" to R.string.mexerica_role_codaba,
        "cofrinha" to R.string.mexerica_role_cofrinha,
        "colheitor" to R.string.mexerica_role_colheitor,
        "comissao" to R.string.mexerica_role_comissao,
        "contamora" to R.string.mexerica_role_contamora,
        "cortelao" to R.string.mexerica_role_cortelao,
        "cripitanga" to R.string.mexerica_role_cripitanga,
        "datamelao" to R.string.mexerica_role_datamelao,
        "discoco" to R.string.mexerica_role_discoco,
        "doutora-acerola" to R.string.mexerica_role_doutora_acerola,
        "dutoranja" to R.string.mexerica_role_dutoranja,
        "espiaranja" to R.string.mexerica_role_espiaranja,
        "estocado" to R.string.mexerica_role_estocado,
        "etiquetamara" to R.string.mexerica_role_etiquetamara,
        "famora" to R.string.mexerica_role_famora,
        "feirante" to R.string.mexerica_role_feirante,
        "feirinha" to R.string.mexerica_role_feirinha,
        "feirometro" to R.string.mexerica_role_feirometro,
        "figmigo" to R.string.mexerica_role_figmigo,
        "figuinho" to R.string.mexerica_role_figuinho,
        "fofoquiwi" to R.string.mexerica_role_fofoquiwi,
        "fucaranja" to R.string.mexerica_role_fucaranja,
        "futurango" to R.string.mexerica_role_futurango,
        "gavetinha" to R.string.mexerica_role_gavetinha,
        "gentarina" to R.string.mexerica_role_gentarina,
        "gentileza" to R.string.mexerica_role_gentileza,
        "googaba" to R.string.mexerica_role_googaba,
        "gravatanga" to R.string.mexerica_role_gravatanga,
        "gritamelo" to R.string.mexerica_role_gritamelo,
        "guardacoco" to R.string.mexerica_role_guardacoco,
        "holofruta" to R.string.mexerica_role_holofruta,
        "humanana" to R.string.mexerica_role_humanana,
        "imaginanas" to R.string.mexerica_role_imaginanas,
        "instapera" to R.string.mexerica_role_instapera,
        "jabuticlausula" to R.string.mexerica_role_jabuticlausula,
        "jamelao" to R.string.mexerica_role_jamelao,
        "lancafruta" to R.string.mexerica_role_lancafruta,
        "lancheira" to R.string.mexerica_role_lancheira,
        "leaoranja" to R.string.mexerica_role_leaoranja,
        "leiranja" to R.string.mexerica_role_leiranja,
        "lichia-boy" to R.string.mexerica_role_lichia_boy,
        "licitacai" to R.string.mexerica_role_licitacai,
        "limao-sombrio" to R.string.mexerica_role_limao_sombrio,
        "linguim" to R.string.mexerica_role_linguim,
        "liquidifruta" to R.string.mexerica_role_liquidifruta,
        "livrinho" to R.string.mexerica_role_livrinho,
        "lupima" to R.string.mexerica_role_lupima,
        "macahattan" to R.string.mexerica_role_macahattan,
        "mangueira" to R.string.mexerica_role_mangueira,
        "maracuja-lunar" to R.string.mexerica_role_maracuja_lunar,
        "mercaju" to R.string.mexerica_role_mercaju,
        "mestre-jaca" to R.string.mexerica_role_mestre_jaca,
        "metuva" to R.string.mexerica_role_metuva,
        "molduraca" to R.string.mexerica_role_molduraca,
        "notinha" to R.string.mexerica_role_notinha,
        "palavrango" to R.string.mexerica_role_palavrango,
        "papaia" to R.string.mexerica_role_papaia,
        "pautinha" to R.string.mexerica_role_pautinha,
        "pincelima" to R.string.mexerica_role_pincelima,
        "pitanguel" to R.string.mexerica_role_pitanguel,
        "pitchaya" to R.string.mexerica_role_pitchaya,
        "pixtache" to R.string.mexerica_role_pixtache,
        "planilhaca" to R.string.mexerica_role_planilhaca,
        "polpinha" to R.string.mexerica_role_polpinha,
        "pomarca" to R.string.mexerica_role_pomarca,
        "pomarzao" to R.string.mexerica_role_pomarzao,
        "pomita" to R.string.mexerica_role_pomita,
        "prontopera" to R.string.mexerica_role_prontopera,
        "prospecaqui" to R.string.mexerica_role_prospecaqui,
        "provinha" to R.string.mexerica_role_provinha,
        "quermesse" to R.string.mexerica_role_quermesse,
        "rabisco" to R.string.mexerica_role_rabisco,
        "rankiwi" to R.string.mexerica_role_rankiwi,
        "retoquinho" to R.string.mexerica_role_retoquinho,
        "roteiruva" to R.string.mexerica_role_roteiruva,
        "sabioliva" to R.string.mexerica_role_sabioliva,
        "saladinha" to R.string.mexerica_role_saladinha,
        "shopequi" to R.string.mexerica_role_shopequi,
        "sitiozinho" to R.string.mexerica_role_sitiozinho,
        "telegoiaba" to R.string.mexerica_role_telegoiaba,
        "tesourango" to R.string.mexerica_role_tesourango,
        "tiktomate" to R.string.mexerica_role_tiktomate,
        "togaca" to R.string.mexerica_role_togaca,
        "tradoiaba" to R.string.mexerica_role_tradoiaba,
        "trocaja" to R.string.mexerica_role_trocaja,
        "tubacate" to R.string.mexerica_role_tubacate,
        "vendoca" to R.string.mexerica_role_vendoca,
        "xerifruta" to R.string.mexerica_role_xerifruta,
        "xuxu" to R.string.mexerica_role_xuxu,
        "zapim" to R.string.mexerica_role_zapim,
    )
}

/** A Bot's function beside its name. */
@Composable
fun BotRoleTag(title: String, modifier: Modifier = Modifier) {
    Text(title, modifier.background(MaterialTheme.colorScheme.secondaryContainer, RoundedCornerShape(6.dp)).padding(horizontal = 7.dp, vertical = 2.5.dp),
        style = IosText.caption2, fontWeight = FontWeight.Medium, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
}

/** What a Bot's row says at a glance. A question is the Inbox's, so it is never one of these. */
enum class BotActivity(@param:StringRes val title: Int) {
    Working(R.string.mexerica_look_working), Ready(R.string.mexerica_look_ready), Quiet(R.string.mexerica_look_quiet);

    companion object {
        fun of(row: AgentConversation, typing: Boolean, bot: AgentConversation?): BotActivity = when {
            typing || bot?.let(::inTurn) == true -> Working
            row.hasUnreadPosts() -> Ready
            else -> Quiet
        }

        /** Whether [bot] is in the middle of a turn, on any provider. */
        fun inTurn(bot: AgentConversation): Boolean =
            if (bot.agentRuntime != null && bot.agentRuntime != "nuphos")
                bot.runtimeState?.get("state")?.stringValue == "active" && bot.runtimeState["phase"]?.stringValue != "resume_disconnected"
            else bot.activeRun != null
    }
}

fun AgentStore.activity(row: AgentConversation): BotActivity =
    BotActivity.of(row, row.botTyping(::typingIn), botRow((if (row.isChannel) row.botId else row.sessionId) ?: ""))

/** How the Bots list is grouped, kept on this device. */
enum class BotGrouping(@param:StringRes val title: Int) { Status(R.string.mexerica_look_by_status), Section(R.string.mexerica_look_by_section) }

/** A list's name with the menu that says how it is grouped; no options, no menu. */
@Composable
fun <T> GroupHeader(title: String, menu: String, tag: String, options: List<Pair<T, String>>, selected: T, onSelect: (T) -> Unit) {
    val colors = MaterialTheme.colorScheme
    var open by remember { mutableStateOf(false) }
    Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).padding(start = 16.dp, end = 8.dp, top = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(title, Modifier.weight(1f).semantics { heading() }, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold, color = colors.onSurface)
        val chosen = options.firstOrNull { it.first == selected }?.second ?: return@Row
        Box {
            Row(Modifier.heightIn(min = 48.dp).clickable(role = Role.DropdownList) { open = true }.semantics { contentDescription = "$menu, $chosen" }
                .padding(horizontal = 8.dp).testTag(tag), verticalAlignment = Alignment.CenterVertically) {
                Text(chosen, style = IosText.subheadline, color = colors.onSurfaceVariant)
                Spacer(Modifier.width(4.dp))
                Icon(painterResource(R.drawable.mexerica_home_chev_d), null, Modifier.size(14.dp), tint = colors.onSurfaceVariant)
            }
            DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
                options.forEach { (value, label) ->
                    DropdownMenuItem(text = { Text(label) }, onClick = { open = false; onSelect(value) },
                        trailingIcon = { if (value == selected) Icon(painterResource(R.drawable.mexerica_home_check), null, Modifier.size(18.dp)) },
                        modifier = Modifier.testTag("$tag:$value"))
                }
            }
        }
    }
}

/** A state's name over the rows in it. */
@Composable
fun StateHeader(title: String) {
    Text(title, Modifier.fillMaxWidth().padding(start = 20.dp, end = 16.dp, top = 12.dp, bottom = 4.dp).semantics { heading() },
        style = IosText.body, fontWeight = FontWeight.Medium, color = MaterialTheme.colorScheme.onSurface)
}

/** A line that stands where a group has nothing. */
@Composable
fun QuietLine(text: String) {
    Text(text, Modifier.fillMaxWidth().padding(start = 20.dp, end = 16.dp, top = 6.dp, bottom = 10.dp), style = IosText.subheadline, color = LocalMuted.current)
}
