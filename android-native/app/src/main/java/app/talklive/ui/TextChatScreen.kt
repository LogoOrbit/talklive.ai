package app.talklive.ui

import app.talklive.ui.components.tapOnce
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.StartOffset
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.Send
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Call
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Flag
import androidx.compose.material.icons.rounded.HourglassTop
import androidx.compose.material.icons.rounded.HowToReg
import androidx.compose.material.icons.rounded.PersonAdd
import androidx.compose.material.icons.rounded.SkipNext
import androidx.compose.material.icons.rounded.SportsEsports
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.FilledTonalIconButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import app.talklive.R
import app.talklive.call.CallPhase
import app.talklive.call.CallState
import app.talklive.data.Icebreaker
import app.talklive.net.Partner
import app.talklive.social.ChatMessage
import app.talklive.ui.animals.AnimalAvatar
import app.talklive.ui.components.BrandGradient
import app.talklive.ui.social.MessageBubble
import app.talklive.ui.social.jumpHighlight
import app.talklive.ui.social.TypingBubble
import app.talklive.ui.theme.BrandBlue
import app.talklive.ui.theme.Danger
import androidx.compose.foundation.basicMarquee
import app.talklive.ui.chat.ChatAction
import app.talklive.ui.chat.Composer
import androidx.compose.material.icons.rounded.Lightbulb
import kotlinx.coroutines.launch

/** The six reactions a stranger message can get (server/index.js REACTIONS). */
private val MESSAGE_REACTIONS = listOf("👍", "❤️", "😂", "😮", "😢", "🔥")

@Composable
fun TextChatScreen(
    state: CallState,
    messages: List<ChatMessage>,
    myAnimal: String?,
    friendStatus: FriendStatus,
    icebreakers: (Int) -> List<Icebreaker>,
    onSend: (String, String?) -> Unit,
    onTyping: () -> Unit,
    onReact: (String, String) -> Unit,
    onAddFriend: () -> Unit,
    onRequestPending: () -> Unit = {},
    onReport: (String) -> Unit,
    onNext: () -> Unit,
    onEnd: () -> Unit,
    onGames: (() -> Unit)? = null,
    onSwitchToVoice: (() -> Unit)? = null,
    onSendGif: ((app.talklive.social.Gif) -> Unit)? = null,
) {
    val partner = (state.phase as? CallPhase.Connected)?.partner
    var draft by remember { mutableStateOf("") }
    var replyTo by remember { mutableStateOf<ChatMessage?>(null) }
    var reactingTo by remember { mutableStateOf<ChatMessage?>(null) }
    var reporting by remember { mutableStateOf(false) }
    var showPartner by remember { mutableStateOf(false) }
    // A fresh set of icebreakers for every new person.
    var ideas by remember(partner?.clientId) { mutableStateOf(icebreakers(3)) }
    val listState = rememberLazyListState()
    val scope = rememberCoroutineScope()
    LaunchedEffect(messages.size, state.partnerTyping) { if (messages.isNotEmpty()) listState.animateScrollToItem(0) }
    LaunchedEffect(partner?.clientId) { draft = ""; replyTo = null }
    // "Delete for me": a stranger chat lives only on this screen, so it goes from here.
    val hiddenIds = remember(partner?.clientId) { androidx.compose.runtime.mutableStateListOf<String>() }
    val shownMessages = if (hiddenIds.isEmpty()) messages else messages.filterNot { it.id in hiddenIds }
    val translations = app.talklive.chat.rememberChatTranslations(shownMessages)

    // Covers Home completely: taps on empty space must not reach the buttons underneath.
    Column(Modifier.fillMaxSize().clickable(interactionSource = remember { androidx.compose.foundation.interaction.MutableInteractionSource() }, indication = null) {}.background(MaterialTheme.colorScheme.background).imePadding()) {
        // While searching the middle of the screen says it all: just a way out up here.
        if (partner == null) Box(Modifier.fillMaxWidth().statusBarsPadding().padding(horizontal = 16.dp, vertical = 8.dp)) {
            app.talklive.ui.call.LeaveButton(onEnd)
        } else
        // Header: who, and the way to the next person.
        Surface(color = MaterialTheme.colorScheme.surface) {
            Row(Modifier.fillMaxWidth().statusBarsPadding().padding(horizontal = 4.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                IconButton(onClick = onEnd) { Icon(Icons.Rounded.Close, stringResource(R.string.end)) }
                AnimatedContent(targetState = partner, label = "who", modifier = Modifier.weight(1f)) { p ->
                    Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).clickable(enabled = p != null) { showPartner = true }, verticalAlignment = Alignment.CenterVertically) {
                        AnimalAvatar(p?.animal ?: myAnimal, p?.username, 40.dp)
                        Spacer(Modifier.width(12.dp))
                        Column(Modifier.weight(1f)) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                app.talklive.ui.components.PlusName(
                                    p?.username ?: stringResource(R.string.searching_chat), p?.premium == true,
                                    MaterialTheme.typography.titleMedium, color = MaterialTheme.colorScheme.onSurface,
                                    modifier = Modifier.weight(1f, fill = false),
                                )
                                if (p?.premium == true) { Spacer(Modifier.width(6.dp)); app.talklive.ui.components.PlusTag() }
                            }
                            if (p != null) {
                                // While they are away or typing, show that, else just where they are.
                                Text(
                                    when {
                                        state.partnerTyping -> stringResource(R.string.typing)
                                        state.partnerOffline -> stringResource(R.string.partner_offline_short)
                                        state.partnerAway -> stringResource(R.string.partner_away)
                                        else -> listOfNotNull(app.talklive.ui.social.flag(p.countryCode), p.country).joinToString(" ").ifBlank { partnerLine(p) }
                                    },
                                    style = MaterialTheme.typography.labelMedium,
                                    color = if (state.partnerTyping) app.talklive.ui.theme.AccentText else MaterialTheme.colorScheme.onSurfaceVariant,
                                    maxLines = 1, overflow = TextOverflow.Ellipsis,
                                )
                            }
                        }
                    }
                }
                // Call (spins while it rings on their side) and Next; the rest is in the + tray.
                if (onSwitchToVoice != null) {
                    Spacer(Modifier.width(6.dp))
                    VoiceInviteButton(ringing = state.voiceInviteSent, onClick = onSwitchToVoice)
                }
                Spacer(Modifier.width(8.dp))
                Row(
                    Modifier.height(40.dp).clip(CircleShape).background(BrandGradient).tapOnce(windowMs = 700, onClick = onNext).padding(start = 14.dp, end = 10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(stringResource(R.string.next), color = Color.White, style = MaterialTheme.typography.labelLarge, maxLines = 1)
                    Spacer(Modifier.width(2.dp))
                    Icon(Icons.Rounded.SkipNext, null, tint = Color.White, modifier = Modifier.size(18.dp))
                }
                Spacer(Modifier.width(4.dp))
            }
        }

        AnimatedVisibility(partner != null && state.partnerOffline, enter = expandVertically() + fadeIn(), exit = shrinkVertically() + fadeOut()) {
            app.talklive.ui.components.PartnerOfflineBanner(partner?.username ?: "", onEnd, Modifier.padding(horizontal = 12.dp, vertical = 8.dp))
        }
        if (partner == null) {
            Searching(Modifier.weight(1f), myAnimal, (state.phase as? CallPhase.Searching)?.etaSeconds)
        } else {
            val byId = remember(messages) { messages.associateBy { it.id } }
            val newestFirst = shownMessages.asReversed()
            androidx.compose.runtime.CompositionLocalProvider(app.talklive.chat.LocalChatTranslations provides translations) {
                app.talklive.chat.AutoTranslateRow(Modifier.fillMaxWidth().padding(top = 4.dp))
            }
            var jumpedTo by remember { mutableStateOf<String?>(null) }
            LazyColumn(
                state = listState,
                reverseLayout = true,
                modifier = Modifier.weight(1f).fillMaxWidth(),
                contentPadding = PaddingValues(12.dp),
                verticalArrangement = Arrangement.spacedBy(2.dp, Alignment.Bottom),
            ) {
                if (state.partnerTyping) item(key = "typing") { TypingBubble() }
                itemsIndexed(newestFirst, key = { _, m -> m.id }) { i, m ->
                    val older = newestFirst.getOrNull(i + 1)
                    val newer = newestFirst.getOrNull(i - 1)
                    Box(Modifier.animateItem().jumpHighlight(m.id == jumpedTo)) {
                        MessageBubble(
                            m,
                            translations = translations,
                            quoted = m.replyTo?.let { byId[it] },
                            firstInGroup = older == null || older.mine != m.mine,
                            lastInGroup = newer == null || newer.mine != m.mine,
                            showStatus = m.status == app.talklive.social.MsgStatus.Failed,
                            onReply = { replyTo = m },
                            onRetry = {},
                            onLongPress = { reactingTo = m },
                            onDoubleTap = { onReact(m.id, "❤️") },
                            onQuoteClick = m.replyTo?.let { q -> {
                                val at = newestFirst.indexOfFirst { it.id == q }
                                if (at >= 0) scope.launch {
                                    listState.animateScrollToItem(at + if (state.partnerTyping) 1 else 0)
                                    jumpedTo = q
                                    kotlinx.coroutines.delay(1400)
                                    if (jumpedTo == q) jumpedTo = null
                                }
                            } },
                        )
                    }
                }
                item(key = "hello") { NewMatchCard(partner) }
            }

            // Icebreakers until the first message.
            AnimatedVisibility(messages.isEmpty(), enter = expandVertically() + fadeIn(), exit = shrinkVertically() + fadeOut()) {
                Column {
                    Text(
                        stringResource(R.string.icebreaker_hint),
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(start = 16.dp, bottom = 6.dp),
                    )
                    LazyRow(contentPadding = PaddingValues(horizontal = 12.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        items(ideas, key = { it.text }) { q ->
                            Surface(
                                onClick = { onSend(q.text, null) },
                                shape = RoundedCornerShape(18.dp),
                                color = MaterialTheme.colorScheme.primaryContainer,
                            ) {
                                Text(
                                    q.text,
                                    style = MaterialTheme.typography.bodyMedium,
                                    color = MaterialTheme.colorScheme.onPrimaryContainer,
                                    modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp),
                                )
                            }
                        }
                        item {
                            TextButton(onClick = { ideas = icebreakers(3) }) { Text(stringResource(R.string.more_ideas)) }
                        }
                    }
                    Spacer(Modifier.height(8.dp))
                }
            }

            // Reply preview + composer.
            AnimatedVisibility(replyTo != null, enter = expandVertically() + fadeIn(), exit = shrinkVertically() + fadeOut()) {
                replyTo?.let { r ->
                    Row(
                        Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surface).padding(start = 16.dp, end = 4.dp, top = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Box(Modifier.width(3.dp).height(32.dp).clip(CircleShape).background(BrandGradient))
                        Spacer(Modifier.width(10.dp))
                        Text(r.text, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                        IconButton(onClick = { replyTo = null }) { Icon(Icons.Rounded.Close, null) }
                    }
                }
            }
            val friendLabel = stringResource(
                when (friendStatus) { FriendStatus.Friends -> R.string.friends_label; FriendStatus.Requested -> R.string.request_sent; FriendStatus.None -> R.string.add_friend },
            )
            val actions = buildList {
                add(ChatAction(
                    when (friendStatus) { FriendStatus.Friends -> Icons.Rounded.HowToReg; FriendStatus.Requested -> Icons.Rounded.Check; FriendStatus.None -> Icons.Rounded.PersonAdd },
                    friendLabel, enabled = friendStatus != FriendStatus.Friends, keepOpen = true,
                    done = friendStatus == FriendStatus.Requested,
                    onClick = { if (friendStatus == FriendStatus.None) onAddFriend() else onRequestPending() },
                ))
                if (onSwitchToVoice != null) add(ChatAction(Icons.Rounded.Call, stringResource(if (state.voiceInviteSent) R.string.calling_short else R.string.voice_call_short), enabled = !state.voiceInviteSent, onClick = onSwitchToVoice))
                if (onGames != null) add(ChatAction(Icons.Rounded.SportsEsports, stringResource(R.string.games_short), onClick = onGames))
                add(ChatAction(Icons.Rounded.Lightbulb, stringResource(R.string.idea_short), onClick = { icebreakers(1).firstOrNull()?.let { draft = it.text } }))
                add(ChatAction(Icons.Rounded.Flag, stringResource(R.string.report), tint = Danger, onClick = { reporting = true }))
            }
            Composer(
                draft = draft,
                onDraft = { draft = it; if (it.isNotBlank()) onTyping() },
                onSend = {
                    onSend(draft, replyTo?.id)
                    draft = ""
                    replyTo = null
                    scope.launch { listState.animateScrollToItem(0) }
                },
                onGif = onSendGif,
                actions = actions,
            )
        }
    }

    reactingTo?.let { m ->
        AlertDialog(
            onDismissRequest = { reactingTo = null },
            text = {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceEvenly) {
                    MESSAGE_REACTIONS.forEach { e ->
                        Box(
                            Modifier.size(44.dp).clip(CircleShape)
                                .background(if (m.myReaction == e) MaterialTheme.colorScheme.primaryContainer else Color.Transparent)
                                .clickable { onReact(m.id, e); reactingTo = null },
                            contentAlignment = Alignment.Center,
                        ) { Text(e, style = MaterialTheme.typography.headlineSmall) }
                    }
                }
            },
            confirmButton = { TextButton(onClick = { replyTo = m; reactingTo = null }) { Text(stringResource(R.string.reply)) } },
            dismissButton = {
                TextButton(onClick = { hiddenIds.add(m.id); if (replyTo?.id == m.id) replyTo = null; reactingTo = null }) {
                    Text(stringResource(R.string.delete_for_me), color = app.talklive.ui.theme.DangerText)
                }
            },
        )
    }

    if (showPartner && partner != null) PartnerSheet(partner, friendStatus, onAddFriend, onReport = { reporting = true }) { showPartner = false }

    if (reporting) {
        val reasons = listOf(
            "inappropriate" to R.string.report_inappropriate,
            "harassment" to R.string.report_harassment,
            "spam" to R.string.report_spam,
            "underage" to R.string.report_underage,
        )
        AlertDialog(
            onDismissRequest = { reporting = false },
            title = { Text(stringResource(R.string.report_title)) },
            text = {
                Column {
                    Text(stringResource(R.string.report_body), color = MaterialTheme.colorScheme.onSurfaceVariant)
                    reasons.forEach { (key, label) -> TextButton(onClick = { reporting = false; onReport(key) }) { Text(stringResource(label), color = app.talklive.ui.theme.DangerText) } }
                }
            },
            confirmButton = {},
            dismissButton = { TextButton(onClick = { reporting = false }) { Text(stringResource(R.string.cancel)) } },
        )
    }
}

/**
 * Looking for someone: your face in the middle, other people's faces drifting
 * on two orbits, and a soft scanner sweep that lights each face up as it
 * passes - as if the app were looking through who is online right now.
 */
@Composable
private fun Searching(modifier: Modifier, myAnimal: String?, eta: Int?) {
    val still = app.talklive.ui.theme.LocalReduceMotion.current
    val t = rememberInfiniteTransition(label = "orbit")
    val spin by t.animateFloat(0f, 1f, infiniteRepeatable(tween(14000, easing = LinearEasing)), label = "spin")
    val sweep by t.animateFloat(0f, 360f, infiniteRepeatable(tween(2600, easing = LinearEasing)), label = "sweep")
    val breathe by t.animateFloat(0f, 1f, infiniteRepeatable(tween(1800, easing = androidx.compose.animation.core.FastOutSlowInEasing), RepeatMode.Reverse), label = "breathe")
    val accent = BrandBlue
    val cyan = Color(0xFF00C6FF)
    val faces = remember { listOf("fox", "panda", "owl", "cat", "koala", "penguin", "tiger", "rabbit").filter { it != myAnimal }.take(7) }
    Column(modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center) {
        Box(Modifier.size(260.dp), contentAlignment = Alignment.Center) {
            // Glow, orbits and the scanner sweep.
            Box(
                Modifier.matchParentSize().drawBehind {
                    val c = center
                    val r = size.minDimension / 2
                    val glow = if (still) 0.5f else breathe
                    drawCircle(
                        androidx.compose.ui.graphics.Brush.radialGradient(listOf(accent.copy(alpha = 0.22f + 0.10f * glow), Color.Transparent), c, r * (0.62f + 0.06f * glow)),
                        radius = r, center = c,
                    )
                    listOf(0.60f, 0.94f).forEach { k ->
                        drawCircle(accent.copy(alpha = 0.16f), radius = r * k, center = c, style = Stroke(1.dp.toPx()))
                    }
                    if (!still) {
                        rotate(sweep, c) {
                            drawArc(
                                androidx.compose.ui.graphics.Brush.sweepGradient(
                                    0f to Color.Transparent, 0.78f to Color.Transparent, 0.97f to cyan.copy(alpha = 0.35f), 1f to Color.Transparent, center = c,
                                ),
                                startAngle = 0f, sweepAngle = 360f, useCenter = true,
                                topLeft = androidx.compose.ui.geometry.Offset(c.x - r * 0.94f, c.y - r * 0.94f),
                                size = androidx.compose.ui.geometry.Size(r * 1.88f, r * 1.88f),
                            )
                        }
                    }
                },
            )
            // Faces on two orbits, turning opposite ways; each brightens as the sweep passes it.
            faces.forEachIndexed { i, id ->
                val outer = i % 2 == 0
                val count = if (outer) (faces.size + 1) / 2 else faces.size / 2
                val slot = i / 2
                val base = 360f * slot / count.coerceAtLeast(1) + if (outer) 0f else 30f
                val angle = base + (if (still) 0f else spin * 360f * (if (outer) 1f else -1.4f))
                val diff = ((sweep - angle) % 360f + 360f) % 360f
                val lit = if (still) 0.7f else (1f - (diff / 120f)).coerceIn(0f, 1f)
                val radius = if (outer) 122.dp else 78.dp
                val size = if (outer) 34.dp else 28.dp
                Box(
                    Modifier
                        .offset {
                            val rad = Math.toRadians(angle.toDouble())
                            val rr = radius.toPx()
                            androidx.compose.ui.unit.IntOffset((kotlin.math.cos(rad) * rr).toInt(), (kotlin.math.sin(rad) * rr).toInt())
                        }
                        .graphicsLayer {
                            alpha = 0.35f + 0.65f * lit
                            val sc = 0.86f + 0.22f * lit
                            scaleX = sc; scaleY = sc
                        },
                ) { AnimalAvatar(id, null, size) }
            }
            // You, breathing gently in the middle.
            Box(
                Modifier.graphicsLayer { val sc = if (still) 1f else 0.97f + 0.05f * breathe; scaleX = sc; scaleY = sc }
                    .clip(CircleShape).background(MaterialTheme.colorScheme.background).padding(4.dp),
            ) { AnimalAvatar(myAnimal, null, 96.dp) }
        }
        Spacer(Modifier.height(18.dp))
        Text(stringResource(R.string.searching_chat), style = MaterialTheme.typography.titleLarge, color = MaterialTheme.colorScheme.onBackground)
        Spacer(Modifier.height(8.dp))
        SearchingHint(still)
        Spacer(Modifier.height(6.dp))
        eta?.takeIf { it > 0 }?.let {
            Text(stringResource(R.string.searching_eta, it), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

/** One line under the title that changes every few seconds, with three dots that wave. */
@Composable
private fun SearchingHint(still: Boolean) {
    val lines = listOf(R.string.searching, R.string.searching_2, R.string.searching_3)
    var i by remember { mutableStateOf(0) }
    LaunchedEffect(still) { if (!still) while (true) { kotlinx.coroutines.delay(3200); i = (i + 1) % lines.size } }
    Row(verticalAlignment = Alignment.CenterVertically) {
        AnimatedContent(
            i,
            transitionSpec = {
                (fadeIn(tween(350)) + androidx.compose.animation.slideInVertically(tween(350)) { it / 2 }) togetherWith
                    (fadeOut(tween(250)) + androidx.compose.animation.slideOutVertically(tween(250)) { -it / 2 })
            },
            label = "hint",
        ) { k -> Text(stringResource(lines[k]), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant) }
        Spacer(Modifier.width(6.dp))
        app.talklive.ui.components.PulsingDots(color = MaterialTheme.colorScheme.onSurfaceVariant, dot = 4.dp)
    }
}

/** First thing in a new chat: who you are talking to. */
@Composable
private fun NewMatchCard(p: Partner) {
    Column(Modifier.fillMaxWidth().padding(vertical = 24.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        AnimalAvatar(p.animal, p.username, 80.dp)
        Spacer(Modifier.height(10.dp))
        Text(
            stringResource(R.string.now_chatting_with, p.username),
            style = MaterialTheme.typography.titleMedium, color = MaterialTheme.colorScheme.onBackground,
            textAlign = androidx.compose.ui.text.style.TextAlign.Center, modifier = Modifier.padding(horizontal = 24.dp),
        )
        Spacer(Modifier.height(4.dp))
        Text(
            partnerLine(p), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = androidx.compose.ui.text.style.TextAlign.Center, modifier = Modifier.padding(horizontal = 24.dp),
        )
        if (p.interests.isNotEmpty()) {
            Spacer(Modifier.height(10.dp))
            InterestChips(p.interests)
        }
    }
}


/** Voice call from a text chat: a round button that shows a turning ring until they answer. */
@Composable
private fun VoiceInviteButton(ringing: Boolean, onClick: () -> Unit) {
    Box(Modifier.size(40.dp), contentAlignment = Alignment.Center) {
        Box(
            Modifier.size(40.dp).clip(CircleShape)
                .background(if (ringing) MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.surfaceVariant)
                .clickable(enabled = !ringing, onClick = onClick),
            contentAlignment = Alignment.Center,
        ) { Icon(Icons.Rounded.Call, stringResource(if (ringing) R.string.calling_short else R.string.voice_call_short), tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(20.dp)) }
        if (ringing) androidx.compose.material3.CircularProgressIndicator(Modifier.size(40.dp), strokeWidth = 2.5.dp, color = MaterialTheme.colorScheme.primary)
    }
}
