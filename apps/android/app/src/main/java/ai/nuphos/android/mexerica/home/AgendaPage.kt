package ai.nuphos.android.mexerica.home

import ai.nuphos.android.R
import ai.nuphos.android.model.AgentConversation
import ai.nuphos.android.ui.components.AgentAvatar
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.YearMonth
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.time.format.TextStyle
import java.time.temporal.WeekFields
import java.util.Locale

private enum class AgendaView { Month, Day }

private sealed interface AgendaLoad {
    data object Loading : AgendaLoad
    data object Failed : AgendaLoad
    data class Ready(val runs: AutomationRuns) : AgendaLoad
}

/**
 * Tasks with the List | Agenda choice when the server announces the calendar (MEP-413); otherwise the Tasks
 * page exactly as it was.
 */
@Composable
fun MexericaTasks(home: MexericaHome, bots: List<AgentConversation>, openConversation: (String) -> Unit, content: @Composable () -> Unit) {
    // The team's projects (MEP-500): an entry over the list, their sheets, and their rows inside it.
    val list: @Composable () -> Unit = {
        androidx.compose.runtime.CompositionLocalProvider(LocalMexericaHome provides home) {
            Column(Modifier.fillMaxSize()) {
                ai.nuphos.android.mexerica.projects.ProjectsEntry(home)
                Box(Modifier.weight(1f)) { content() }
            }
        }
        ai.nuphos.android.mexerica.projects.ProjectsOverlays(home, ai.nuphos.android.ui.LocalAgentStore.current,
            ai.nuphos.android.ui.chat.LocalNewTaskRequest.current)
    }
    if (!home.calendarAvailable) { list(); return }
    Column(Modifier.fillMaxSize()) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp).clip(RoundedCornerShape(16.dp))
            .background(MaterialTheme.colorScheme.onSurface.copy(alpha = 0.06f)).padding(4.dp)) {
            Segment(stringResource(R.string.mexerica_home_list), home.tasksMode == TasksMode.List, "tasks-mode-list") { home.tasksMode = TasksMode.List }
            Segment(stringResource(R.string.mexerica_home_agenda), home.tasksMode == TasksMode.Agenda, "tasks-mode-agenda") { home.tasksMode = TasksMode.Agenda }
        }
        Box(Modifier.weight(1f)) {
            if (home.tasksMode == TasksMode.List) list() else AgendaPage(home, bots, openConversation)
        }
    }
}

@Composable
private fun androidx.compose.foundation.layout.RowScope.Segment(label: String, selected: Boolean, tag: String, onClick: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    Box(
        Modifier.weight(1f).heightIn(min = 44.dp).clip(RoundedCornerShape(12.dp))
            .then(if (selected) Modifier.background(colors.surface).border(1.dp, colors.onSurface.copy(alpha = 0.10f), RoundedCornerShape(12.dp)) else Modifier)
            .selectable(selected, role = Role.Tab, onClick = onClick).testTag(tag),
        contentAlignment = Alignment.Center,
    ) {
        Text(label, style = MaterialTheme.typography.bodyLarge, color = if (selected) colors.onSurface else colors.onSurfaceVariant,
            fontWeight = if (selected) FontWeight.Medium else FontWeight.Normal)
    }
}

/** The automations' Month and Day views, read from /automation-runs for the visible month in this device's zone. */
@Composable
private fun AgendaPage(home: MexericaHome, bots: List<AgentConversation>, openConversation: (String) -> Unit) {
    val teamId = home.teamId ?: return
    val zone = remember { ZoneId.systemDefault() }
    val locale = LocalConfiguration.current.locales[0]
    val today = LocalDate.now(zone)
    var view by rememberSaveable { mutableStateOf(AgendaView.Month) }
    var day by rememberSaveable { mutableStateOf(today) }
    val month = YearMonth.from(day)
    var load by remember { mutableStateOf<AgendaLoad>(AgendaLoad.Loading) }
    var attempt by remember { mutableIntStateOf(0) }
    var opened by remember { mutableStateOf<CalendarAutomation?>(null) }
    val api = remember(home.token, teamId) { MexericaHomeApi(home.token, teamId) }
    LaunchedEffect(api, month, attempt) {
        if (load !is AgendaLoad.Ready) load = AgendaLoad.Loading
        val (from, to) = AgendaCalendar.window(month, zone)
        load = try { AgendaLoad.Ready(api.automationRuns(from, to)) } catch (e: CancellationException) { throw e } catch (e: Exception) { AgendaLoad.Failed }
    }
    val data = (load as? AgendaLoad.Ready)?.runs
    val byDay = remember(data) { data?.let { AgendaCalendar.runsByDay(it.runs, zone) }.orEmpty() }
    val automations = remember(data) { data?.automations.orEmpty().associateBy { it.id } }
    fun botOf(automation: CalendarAutomation?) = automation?.targetSessionId?.let { id -> bots.firstOrNull { id in BotSections.ids(it) } }

    Column(Modifier.fillMaxSize()) {
        Row(Modifier.padding(horizontal = 16.dp, vertical = 4.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Chip(stringResource(R.string.mexerica_home_month), view == AgendaView.Month) { view = AgendaView.Month }
            Chip(stringResource(R.string.mexerica_home_day), view == AgendaView.Day) { view = AgendaView.Day }
        }
        val title = if (view == AgendaView.Month) month.atDay(1).format(DateTimeFormatter.ofPattern("LLLL yyyy", locale))
            else day.format(DateTimeFormatter.ofLocalizedDate(FormatStyle.FULL).withLocale(locale))
        Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 8.dp, top = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(title, Modifier.weight(1f).semantics { heading() }, style = MaterialTheme.typography.titleLarge, maxLines = 2, overflow = TextOverflow.Ellipsis)
            TextButton(onClick = { day = today }, modifier = Modifier.testTag("agenda-today")) {
                Text(stringResource(R.string.mexerica_home_today), color = MaterialTheme.colorScheme.onSurface)
            }
            IconButton(onClick = { day = if (view == AgendaView.Month) day.minusMonths(1).withDayOfMonth(1) else day.minusDays(1) }) {
                Icon(painterResource(R.drawable.mexerica_home_chev_l), stringResource(R.string.mexerica_home_previous), Modifier.size(22.dp))
            }
            IconButton(onClick = { day = if (view == AgendaView.Month) day.plusMonths(1).withDayOfMonth(1) else day.plusDays(1) }) {
                Icon(painterResource(R.drawable.mexerica_home_chev_r), stringResource(R.string.mexerica_home_next), Modifier.size(22.dp))
            }
        }
        when (load) {
            AgendaLoad.Loading -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { CircularProgressIndicator(color = MaterialTheme.colorScheme.onSurface) }
            AgendaLoad.Failed -> Column(Modifier.fillMaxSize().padding(24.dp), horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.Center) {
                Text(stringResource(R.string.mexerica_home_agenda_failed), textAlign = TextAlign.Center)
                TextButton(onClick = { attempt++ }) { Text(stringResource(R.string.try_again), color = MaterialTheme.colorScheme.onSurface) }
            }
            is AgendaLoad.Ready -> if (view == AgendaView.Month) LazyColumn(Modifier.fillMaxSize().testTag("agenda-month")) {
                item { MonthGrid(month, day, today, byDay, locale) { day = it } }
                if (data?.truncated == true) item { Notice(stringResource(R.string.mexerica_home_agenda_truncated)) }
                val runs = byDay[day].orEmpty()
                item {
                    val label = day.format(DateTimeFormatter.ofPattern("EEEE, d MMMM", locale))
                    Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, top = 14.dp, bottom = 4.dp)) {
                        Text(if (day == today) stringResource(R.string.mexerica_home_today_day, label) else label.replaceFirstChar { it.titlecase(locale) },
                            Modifier.weight(1f), style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        Text(pluralStringResource(R.plurals.mexerica_home_runs, runs.size, runs.size), style = MaterialTheme.typography.labelLarge,
                            color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
                if (runs.isEmpty()) item { Notice(stringResource(R.string.mexerica_home_no_runs)) }
                items(runs, key = { "${it.automationId}:${it.at}" }) { run ->
                    val automation = automations[run.automationId]
                    RunRow(run, automation, botOf(automation), zone, locale) { opened = automation }
                }
                paused(data?.automations.orEmpty(), ::botOf) { opened = it }
                item { Spacer(Modifier.height(24.dp)) }
            } else DayView(day, today, byDay[day].orEmpty(), automations, ::botOf, zone, locale) { opened = it }
        }
    }
    opened?.let { automation ->
        AutomationSheet(home, teamId, automation, botOf(automation), data?.runs.orEmpty(), zone, locale, openConversation,
            onChanged = { attempt++ }) { opened = null }
    }
}

private fun androidx.compose.foundation.lazy.LazyListScope.paused(
    automations: List<CalendarAutomation>, botOf: (CalendarAutomation?) -> AgentConversation?, open: (CalendarAutomation) -> Unit,
) {
    val paused = automations.filter { !it.enabled }
    if (paused.isEmpty()) return
    item(key = "paused") {
        Text(stringResource(R.string.mexerica_home_paused), Modifier.padding(start = 16.dp, top = 18.dp, bottom = 4.dp),
            style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
    items(paused, key = { "paused:${it.id}" }) { automation ->
        AutomationRow(automation, botOf(automation), leading = null, trailing = { Icon(painterResource(R.drawable.mexerica_home_pause), null, Modifier.size(18.dp),
            tint = MaterialTheme.colorScheme.onSurfaceVariant) }) { open(automation) }
    }
}

@Composable
private fun MonthGrid(month: YearMonth, selected: LocalDate, today: LocalDate, byDay: Map<LocalDate, List<CalendarRun>>, locale: Locale, onPick: (LocalDate) -> Unit) {
    val colors = MaterialTheme.colorScheme
    val firstDay = WeekFields.of(locale).firstDayOfWeek
    val weeks = AgendaCalendar.monthGrid(month, firstDay)
    Column(Modifier.fillMaxWidth().padding(horizontal = 8.dp)) {
        Row(Modifier.fillMaxWidth().padding(vertical = 8.dp)) {
            weeks.first().forEach { d ->
                Text(d.dayOfWeek.getDisplayName(TextStyle.NARROW, locale), Modifier.weight(1f), textAlign = TextAlign.Center,
                    style = MaterialTheme.typography.labelMedium, color = colors.onSurfaceVariant)
            }
        }
        weeks.forEach { week ->
            Row(Modifier.fillMaxWidth()) {
                week.forEach { d ->
                    val runs = byDay[d].orEmpty()
                    val inMonth = YearMonth.from(d) == month
                    val isSelected = d == selected
                    val label = d.format(DateTimeFormatter.ofLocalizedDate(FormatStyle.LONG).withLocale(locale)) +
                        ", " + pluralStringResourceSafe(runs.size)
                    Column(
                        Modifier.weight(1f).heightIn(min = 52.dp).clip(RoundedCornerShape(12.dp))
                            .selectable(isSelected, role = Role.Button) { onPick(d) }
                            .semantics(mergeDescendants = true) { contentDescription = label }
                            .testTag("agenda-day:$d").padding(vertical = 4.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                    ) {
                        Box(Modifier.size(36.dp).clip(CircleShape).then(when {
                            isSelected -> Modifier.background(colors.onSurface)
                            d == today -> Modifier.border(1.5.dp, colors.onSurface, CircleShape)
                            else -> Modifier
                        }), contentAlignment = Alignment.Center) {
                            Text("${d.dayOfMonth}", color = when { isSelected -> colors.surface; inMonth -> colors.onSurface; else -> colors.onSurface.copy(alpha = 0.35f) },
                                style = MaterialTheme.typography.bodyLarge, fontWeight = if (d == today) FontWeight.SemiBold else FontWeight.Normal)
                        }
                        Row(Modifier.height(8.dp).padding(top = 3.dp), horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                            runs.take(4).forEach { run -> Dot(run.state, if (inMonth) 1f else 0.4f) }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun pluralStringResourceSafe(count: Int): String = pluralStringResource(R.plurals.mexerica_home_runs, count, count)

@Composable
private fun Dot(state: RunState, alpha: Float) {
    val ink = MaterialTheme.colorScheme.onSurface.copy(alpha = alpha)
    val hollow = state == RunState.Missed || state == RunState.Failed
    Box(Modifier.size(5.dp).clip(CircleShape).then(if (hollow) Modifier.border(1.dp, ink, CircleShape) else Modifier.background(ink)))
}

@Composable
private fun DayView(
    day: LocalDate, today: LocalDate, runs: List<CalendarRun>, automations: Map<String, CalendarAutomation>,
    botOf: (CalendarAutomation?) -> AgentConversation?, zone: ZoneId, locale: Locale, open: (CalendarAutomation?) -> Unit,
) {
    val byHour = runs.groupBy { it.at.atZone(zone).hour }
    val now = Instant.now()
    val nowFraction = AgendaCalendar.nowFraction(day, now, zone)
    val nowHour = nowFraction?.let { (it * 24).toInt() }
    val list = rememberLazyListState(initialFirstVisibleItemIndex = (nowHour ?: byHour.keys.minOrNull() ?: 8).coerceIn(0, 23))
    val colors = MaterialTheme.colorScheme
    LazyColumn(Modifier.fillMaxSize().testTag("agenda-day-view"), state = list) {
        items(24, key = { "hour:$it" }) { hour ->
            Row(Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(start = 16.dp, end = 8.dp)) {
                Text(java.time.LocalTime.of(hour, 0).format(DateTimeFormatter.ofLocalizedTime(FormatStyle.SHORT).withLocale(locale)),
                    Modifier.width(64.dp).padding(top = 6.dp), style = MaterialTheme.typography.labelMedium, color = colors.onSurfaceVariant)
                Column(Modifier.weight(1f)) {
                    HorizontalDivider(color = colors.onSurface.copy(alpha = 0.08f))
                    if (hour == nowHour) Row(Modifier.padding(vertical = 2.dp), verticalAlignment = Alignment.CenterVertically) {
                        Box(Modifier.size(8.dp).clip(CircleShape).background(colors.onSurface))
                        Box(Modifier.weight(1f).height(1.5.dp).background(colors.onSurface))
                        Text(stringResource(R.string.mexerica_home_now), Modifier.padding(start = 6.dp), style = MaterialTheme.typography.labelSmall)
                    }
                    byHour[hour].orEmpty().forEach { run ->
                        val automation = automations[run.automationId]
                        RunRow(run, automation, botOf(automation), zone, locale, showTime = false) { open(automation) }
                    }
                }
            }
        }
        item { Spacer(Modifier.height(24.dp)) }
    }
    if (day != today && runs.isEmpty()) Notice(stringResource(R.string.mexerica_home_no_runs))
}

@Composable
private fun RunRow(run: CalendarRun, automation: CalendarAutomation?, bot: AgentConversation?, zone: ZoneId, locale: Locale, showTime: Boolean = true, onClick: () -> Unit) {
    val time = run.at.atZone(zone).toLocalTime().format(DateTimeFormatter.ofLocalizedTime(FormatStyle.SHORT).withLocale(locale))
    AutomationRow(automation, bot, leading = time.takeIf { showTime }, trailing = { StateLabel(run.state) }, onClick = onClick)
}

@Composable
private fun AutomationRow(automation: CalendarAutomation?, bot: AgentConversation?, leading: String?, trailing: @Composable () -> Unit, onClick: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    Row(Modifier.fillMaxWidth().heightIn(min = 60.dp).clickable(enabled = automation != null, onClick = onClick)
        .padding(horizontal = 16.dp, vertical = 8.dp).testTag("agenda-run:${automation?.id}"),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        if (leading != null) Text(leading, Modifier.width(timeColumnWidth()), style = MaterialTheme.typography.bodyMedium,
            color = colors.onSurfaceVariant, maxLines = 1, softWrap = false)
        if (bot != null) AgentAvatar(bot.sessionId, bot.agentRuntime, 36.dp) else Glyph(R.drawable.mexerica_home_repeat, 36)
        Column(Modifier.weight(1f)) {
            Text(automation?.name.orEmpty(), style = MaterialTheme.typography.bodyLarge, maxLines = 1, overflow = TextOverflow.Ellipsis)
            GeneratedBadge(automation?.source)
            val sub = listOfNotNull(bot?.let(MexericaHome::rowTitle), automation?.let { ruleText(it) }).joinToString(" · ")
            if (sub.isNotEmpty()) Text(sub, style = MaterialTheme.typography.bodyMedium, color = colors.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        trailing()
    }
}

/** Wide enough for the longest time in the app's language, so "10:59 p. m." stays on one line. */
@Composable
private fun timeColumnWidth(): Dp {
    val style = MaterialTheme.typography.bodyMedium
    val locale = LocalConfiguration.current.locales[0]
    val measurer = rememberTextMeasurer()
    val density = LocalDensity.current
    return remember(locale, style, density) {
        val clock = DateTimeFormatter.ofLocalizedTime(FormatStyle.SHORT).withLocale(locale)
        val widest = listOf(LocalTime.of(10, 59), LocalTime.of(22, 59))
            .maxOf { measurer.measure(it.format(clock), style, softWrap = false, maxLines = 1).size.width }
        maxOf(56.dp, with(density) { widest.toDp() } + 2.dp)
    }
}

/** The repeat rule in the app's language with the time in the device's zone; the server's words for an unusual cron. */
@Composable
private fun ruleText(automation: CalendarAutomation): String? {
    val words = AutomationRule.Words(
        daily = stringResource(R.string.mexerica_home_rule_daily),
        weekdays = stringResource(R.string.mexerica_home_rule_weekdays),
        onDays = stringResource(R.string.mexerica_home_rule_on_days),
        monthly = stringResource(R.string.mexerica_home_rule_monthly),
        everyHour = stringResource(R.string.mexerica_home_rule_every_hour),
        everyHours = stringResource(R.string.mexerica_home_rule_every_hours),
        join = stringResource(R.string.mexerica_home_rule_join),
        joinLast = stringResource(R.string.mexerica_home_rule_join_last),
    )
    val locale = LocalConfiguration.current.locales[0]
    val zone = remember { ZoneId.systemDefault() }
    val rule = remember(automation.cronExpression, automation.timeZone, zone) {
        AutomationRule.parse(automation.cronExpression, automation.timeZone, zone, LocalDate.now(zone))
    }
    if (rule != null) return AutomationRule.describe(rule, words, locale)
    val server = automation.scheduleDescription ?: automation.cronExpression ?: return null
    return listOfNotNull(server, automation.timeZone?.takeUnless { it in server }).joinToString(" · ")
}

@Composable
private fun StateLabel(state: RunState) {
    val (icon, label) = when (state) {
        RunState.Upcoming -> R.drawable.mexerica_home_clock to R.string.mexerica_home_state_upcoming
        RunState.Past -> R.drawable.mexerica_home_check to R.string.mexerica_home_state_past
        RunState.Missed -> R.drawable.mexerica_home_x to R.string.mexerica_home_state_missed
        RunState.Failed -> R.drawable.mexerica_home_alert to R.string.mexerica_home_state_failed
    }
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
        Icon(painterResource(icon), null, Modifier.size(16.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
        Text(stringResource(label), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1)
    }
}

@Composable
private fun Notice(text: String) {
    Text(text, Modifier.fillMaxWidth().padding(16.dp), style = MaterialTheme.typography.bodyMedium,
        color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center)
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun AutomationSheet(
    home: MexericaHome, teamId: String, automation: CalendarAutomation, bot: AgentConversation?, runs: List<CalendarRun>,
    zone: ZoneId, locale: Locale, openConversation: (String) -> Unit, onChanged: () -> Unit, onDismiss: () -> Unit,
) {
    val scope = rememberCoroutineScope()
    var enabled by remember(automation.id) { mutableStateOf(automation.enabled) }
    var busy by remember { mutableStateOf(false) }
    var failed by remember { mutableStateOf(false) }
    val colors = MaterialTheme.colorScheme
    val format = DateTimeFormatter.ofLocalizedDateTime(FormatStyle.MEDIUM, FormatStyle.SHORT).withLocale(locale)
    ModalBottomSheet(onDismissRequest = onDismiss) {
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).navigationBarsPadding().padding(horizontal = 24.dp).testTag("agenda-automation-sheet")) {
            Text(automation.name, style = MaterialTheme.typography.titleLarge)
            GeneratedBadge(automation.source)
            bot?.let { Text(stringResource(R.string.mexerica_home_automation_of, MexericaHome.rowTitle(it)), style = MaterialTheme.typography.bodyMedium, color = colors.onSurfaceVariant) }
            Spacer(Modifier.height(16.dp))
            ruleText(automation)?.let { InfoRow(R.drawable.mexerica_home_repeat, stringResource(R.string.mexerica_home_repeats), it) }
            val next = if (enabled) AgendaCalendar.next(runs, automation.id, Instant.now()) else emptyList()
            InfoRow(R.drawable.mexerica_home_clock, stringResource(R.string.mexerica_home_upcoming),
                if (next.isEmpty()) stringResource(R.string.mexerica_home_paused).takeIf { !enabled } ?: "—"
                else next.joinToString("\n") { it.atZone(zone).format(format) })
            if (automation.canManage) Row(Modifier.fillMaxWidth().heightIn(min = 56.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(stringResource(R.string.mexerica_home_active), Modifier.weight(1f), style = MaterialTheme.typography.bodyLarge)
                Switch(checked = enabled, enabled = !busy, modifier = Modifier.testTag("agenda-automation-active"),
                    colors = SwitchDefaults.colors(checkedTrackColor = colors.onSurface, checkedThumbColor = colors.surface),
                    onCheckedChange = { value ->
                        busy = true; failed = false
                        scope.launch {
                            try {
                                MexericaHomeApi.setAutomationEnabled(home.token, teamId, automation.id, value)
                                enabled = value
                                onChanged()
                            } catch (e: CancellationException) { throw e } catch (e: Exception) { failed = true }
                            busy = false
                        }
                    })
            }
            if (failed) Text(stringResource(R.string.mexerica_home_toggle_failed), style = MaterialTheme.typography.bodyMedium)
            automation.targetSessionId?.let { target ->
                Spacer(Modifier.height(8.dp))
                SheetAction(R.drawable.mexerica_home_chat, stringResource(R.string.mexerica_home_open_chat), "agenda-open-chat") {
                    onDismiss(); openConversation(target)
                }
            }
            Spacer(Modifier.height(16.dp))
        }
    }
}

@Composable
private fun InfoRow(icon: Int, label: String, value: String) {
    Row(Modifier.fillMaxWidth().padding(vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(14.dp)) {
        Icon(painterResource(icon), null, Modifier.size(22.dp))
        Column(Modifier.weight(1f)) {
            Text(label, style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Text(value, style = MaterialTheme.typography.bodyLarge)
        }
    }
}
