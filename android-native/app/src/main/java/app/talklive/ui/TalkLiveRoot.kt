package app.talklive.ui

import androidx.compose.foundation.layout.size
import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
import androidx.compose.material.icons.rounded.Notifications
import androidx.compose.material.icons.rounded.Build
import androidx.compose.material.icons.rounded.ChatBubble
import androidx.compose.material.icons.rounded.Shield
import androidx.compose.material.icons.rounded.Call
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.animation.core.spring
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.animation.core.animateFloat
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.height
import androidx.compose.ui.unit.sp
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import androidx.core.content.ContextCompat
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.talklive.R
import app.talklive.call.CallNotice
import app.talklive.call.CallPhase
import app.talklive.call.CallMode
import app.talklive.call.CallService
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.ui.Alignment
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.animation.scaleOut
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import app.talklive.ui.animals.AnimalSetupScreen
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import app.talklive.ui.social.ChatScreen
import app.talklive.ui.social.ChatsScreen
import app.talklive.ui.social.FriendsPane
import app.talklive.ui.social.FriendsScreen
import app.talklive.ui.social.IncomingCallScreen
import app.talklive.ui.social.OutgoingCallScreen
import app.talklive.ui.social.SocialViewModel
import app.talklive.ui.main.MainTab
import app.talklive.ui.main.TabBar
import app.talklive.ui.onboarding.AuthRoute
import app.talklive.ui.onboarding.AuthViewModel
import app.talklive.ui.onboarding.OnboardingFlow
import app.talklive.ui.profile.ProfileScreen

private enum class RootScreen { Onboarding, SignIn, Main }

@Composable
fun TalkLiveRoot(vm: TalkViewModel = hiltViewModel()) {
    val onboarded by vm.onboarded.collectAsStateWithLifecycle()
    val account by vm.account.collectAsStateWithLifecycle()
    val animal by vm.animal.collectAsStateWithLifecycle()
    var signingIn by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(account) { if (account != null) signingIn = false }
    // Signing in (not opening the app already signed in) plays the welcome.
    var hadAccount by remember { mutableStateOf<Boolean?>(null) }
    var celebrate by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(account) {
        val now = account != null
        if (hadAccount == false && now) celebrate = account?.nickname
        hadAccount = now
    }

    // A new guest gets a random face instead of one more screen; it can be
    // changed from Profile. A signed-in account already has its own.
    val context = LocalContext.current
    val engageVm: app.talklive.ui.engage.EngageViewModel = hiltViewModel()
    LaunchedEffect(onboarded, animal, account) {
        if (onboarded && animal == null && account == null) {
            engageVm.setAgeGroup(app.talklive.data.AgeGate.ageGroup(context))
            vm.setAnimal(app.talklive.ui.animals.randomFreeAnimal().id)
        }
    }

    AnimatedContent(
        targetState = when {
            !onboarded -> RootScreen.Onboarding
            signingIn -> RootScreen.SignIn
            else -> RootScreen.Main
        },
        transitionSpec = { (fadeIn(tween(300)) + scaleIn(initialScale = 0.96f)) togetherWith fadeOut(tween(200)) },
        label = "root",
        modifier = Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background),
    ) { screen ->
        when (screen) {
            RootScreen.Onboarding -> OnboardingFlow(hiltViewModel<AuthViewModel>())
            RootScreen.SignIn -> OnboardingFlow(hiltViewModel<AuthViewModel>(), start = AuthRoute.Choose, onClose = { signingIn = false })
            RootScreen.Main -> MainScreen(vm, onSignIn = { signingIn = true })
        }
    }
    celebrate?.let { name -> app.talklive.ui.onboarding.SignedInWelcome(name, animal) { celebrate = null } }
    // Banned: nothing of TalkLive is shown, only why, an appeal, Delete account and Sign out.
    val banned by vm.banned.collectAsStateWithLifecycle()
    banned?.let { BannedScreen(it, signedIn = account != null, vm = vm) }
}

@Composable
private fun MainScreen(vm: TalkViewModel, onSignIn: () -> Unit) {
    val context = LocalContext.current
    val state by vm.state.collectAsStateWithLifecycle()
    val connected by vm.connected.collectAsStateWithLifecycle()
    val visitors by vm.visitorCount.collectAsStateWithLifecycle()
    val dark by vm.dark.collectAsStateWithLifecycle()
    val animal by vm.animal.collectAsStateWithLifecycle()
    val account by vm.account.collectAsStateWithLifecycle()
    val snackbar = remember { SnackbarHostState() }
    var filmMatch by remember { mutableStateOf<String?>(null) }
    var micDenied by remember { mutableStateOf(false) }
    var tab by rememberSaveable { mutableStateOf(MainTab.Talk) }
    val social: SocialViewModel = hiltViewModel()
    var openChat by rememberSaveable { mutableStateOf<String?>(null) }
    // While you were away: back after 10+ minutes, who wrote and who wanted to talk.
    var leftAt by remember { mutableStateOf(0L) }
    var awaySince by remember { mutableStateOf(0L) }
    var away by remember { mutableStateOf<List<Triple<app.talklive.social.Person, Int, Boolean>>?>(null) }
    val lifecycle = androidx.lifecycle.compose.LocalLifecycleOwner.current
    androidx.compose.runtime.DisposableEffect(lifecycle) {
        val obs = androidx.lifecycle.LifecycleEventObserver { _, e ->
            when (e) {
                androidx.lifecycle.Lifecycle.Event.ON_STOP -> leftAt = System.currentTimeMillis()
                androidx.lifecycle.Lifecycle.Event.ON_START -> if (leftAt > 0 && System.currentTimeMillis() - leftAt > 10 * 60_000) awaySince = leftAt
                else -> Unit
            }
        }
        lifecycle.lifecycle.addObserver(obs)
        onDispose { lifecycle.lifecycle.removeObserver(obs) }
    }
    LaunchedEffect(awaySince) {
        if (awaySince == 0L) return@LaunchedEffect
        kotlinx.coroutines.delay(2500) // let the fresh state arrive first
        val people = (social.friends.value + social.history.value).associateBy { it.clientId }
        val called = social.activity.value.filter { it.type == "call_back_request" && it.ts >= awaySince }.map { it.fromClientId }.toSet()
        val wrote = social.unread.value.filterValues { it > 0 }
        val ids = (called + wrote.keys).distinct()
        away = ids.mapNotNull { id -> people[id]?.let { Triple(it, wrote[id] ?: 0, id in called) } }.take(6).ifEmpty { null }
        awaySince = 0L
    }
    val incoming by social.incoming.collectAsStateWithLifecycle()
    val outgoing by social.outgoing.collectAsStateWithLifecycle()
    val totalUnread by social.totalUnread.collectAsStateWithLifecycle()
    val requests by social.requests.collectAsStateWithLifecycle()
    val friends by social.friends.collectAsStateWithLifecycle()
    val sent by social.sent.collectAsStateWithLifecycle()
    LaunchedEffect(Unit) { social.toasts.collect { t -> launch { snackbar.say(t.get(context)) } } }
    val engageVm: app.talklive.ui.engage.EngageViewModel = hiltViewModel()
    // "I am" changed too often today: the earlier choice stays for matching until tomorrow.
    LaunchedEffect(Unit) { engageVm.genderHeld.collect { launch { snackbar.say(context.getString(R.string.gender_held)) } } }
    val engage by engageVm.engage.collectAsStateWithLifecycle()
    val filters by engageVm.filters.collectAsStateWithLifecycle()
    val premium by engageVm.premium.collectAsStateWithLifecycle()
    var showStreak by remember { mutableStateOf(false) }
    var showRewards by remember { mutableStateOf(false) }
    val rewardsVm: app.talklive.ui.rewards.RewardsViewModel = hiltViewModel()
    val levelProgress by rewardsVm.progress.collectAsStateWithLifecycle()
    var showFilters by remember { mutableStateOf(false) }
    // The Plus page; from a free feature it offers to carry on free.
    var showPlus by remember { mutableStateOf<String?>(null) }
    // Why it was opened: the Plus page leads with a line for that (a locked filter, a lost streak).
    var plusWhy by remember { mutableStateOf(app.talklive.ui.engage.PlusWhy()) }
    // The upgrade-moment policy (engage/PlusMoments.kt): one set of rules for every Plus prompt.
    val momentsVm: app.talklive.ui.engage.PlusMomentsViewModel = hiltViewModel()
    val moments = momentsVm.store
    val plusScope = androidx.compose.runtime.rememberCoroutineScope()
    val inCallNow = state.phase is CallPhase.Connecting || state.phase is CallPhase.Connected
    // A restriction (a locked filter, a limit) opens Plus at once; the same one is not repeated in a session after a dismissal.
    fun openPlus(from: String, why: app.talklive.ui.engage.PlusWhy = app.talklive.ui.engage.PlusWhy()) {
        if (why.reason != app.talklive.ui.engage.PlusReason.Generic) {
            val d = moments.decide(app.talklive.engage.PlusMoment.Restrict, app.talklive.engage.MomentContext(premium = premium.active, inCall = inCallNow, key = why.reason.name))
            if (!d.ok) {
                // Still say why nothing happened, as a line and not a screen.
                plusScope.launch { snackbar.say(context.getString(app.talklive.ui.engage.plusWhyTitle(why))) }
                return
            }
        }
        plusWhy = why; showPlus = from
    }
    // The soft card on Home (someone liked you, a good call, the 1-day pass), or null when none is showing.
    var plusCard by remember { mutableStateOf<app.talklive.ui.engage.PlusCardUi?>(null) }
    var goodCall by remember { mutableStateOf(false) }
    fun offerCard() {
        if (premium.active || plusCard != null || inCallNow) return
        val m = moments.best({ app.talklive.engage.MomentContext(premium = premium.active, inCall = inCallNow, goodCall = goodCall, likedCount = 0) },
            listOf(app.talklive.engage.PlusMoment.Good, app.talklive.engage.PlusMoment.Pass)) ?: return
        val card = when (m) {
            app.talklive.engage.PlusMoment.Good -> app.talklive.ui.engage.PlusCardUi(m, context.getString(R.string.plus_moment_good), context.getString(R.string.plus_moment_good_cta))
            else -> app.talklive.ui.engage.PlusCardUi(m, context.getString(R.string.plus_moment_pass, app.talklive.billing.LocalPrice.pass(context, "pass_1d", 1, 2.0).price), context.getString(R.string.plus_moment_pass_cta))
        }
        moments.onShown(m)
        plusCard = card
    }
    // A new session starts when the app comes back after 30 minutes away.
    LaunchedEffect(Unit) { moments.touch() }
    androidx.lifecycle.compose.LifecycleEventEffect(androidx.lifecycle.Lifecycle.Event.ON_RESUME) { moments.touch() }
    LaunchedEffect(goodCall, premium.active) { if (tab == MainTab.Talk && state.phase is CallPhase.Idle) offerCard() }
    // Daily reward: offered once per app open, when a claim is ready and nothing else is going on.
    // Dismissed, the level chip pulses on Home until it is claimed.
    var showDaily by remember { mutableStateOf(false) }
    LaunchedEffect(levelProgress?.canClaim, inCallNow) {
        if (levelProgress?.canClaim == true && !inCallNow && !app.talklive.ui.rewards.DailyOffer.shown) {
            kotlinx.coroutines.delay(1200)
            if (!app.talklive.ui.rewards.DailyOffer.shown) { app.talklive.ui.rewards.DailyOffer.shown = true; showDaily = true }
        }
    }
    if (showDaily) app.talklive.ui.rewards.DailyRewardSheet(rewardsVm, onDismiss = { showDaily = false })
    // Tapped "Get TalkLive Plus" on the first-launch intro: open Plus once home.
    LaunchedEffect(Unit) {
        val ui = context.getSharedPreferences("ui", android.content.Context.MODE_PRIVATE)
        if (ui.getBoolean("plus_after_intro", false)) {
            ui.edit().remove("plus_after_intro").apply()
            kotlinx.coroutines.delay(600)
            openPlus("home")
        }
    }
    // After a call: count it, and if it went well (a mutual heart, or ten minutes) offer a soft card on Home
    // when the policy allows. A guest's 3rd good call still suggests an account (not Plus), once.
    var liveSince by remember { mutableStateOf<Long?>(null) }
    var hearted by remember { mutableStateOf(false) }
    LaunchedEffect(state.mutualHeart) { if (state.mutualHeart) hearted = true }
    LaunchedEffect(state.phase) {
        val p = state.phase
        if (p is CallPhase.Connected) { if (liveSince == null) liveSince = p.sinceMs; return@LaunchedEffect }
        val since = liveSince ?: return@LaunchedEffect
        liveSince = null
        val wasHearted = hearted; hearted = false
        val prefs = context.getSharedPreferences("ui", android.content.Context.MODE_PRIVATE)
        val seconds = (System.currentTimeMillis() - since) / 1000
        moments.finishedCall(seconds)
        if (seconds >= 60) prefs.edit().putInt("good_calls", prefs.getInt("good_calls", 0) + 1).apply()
        if (premium.active) return@LaunchedEffect
        kotlinx.coroutines.delay(1500) // let the call screen close first
        if (account == null && prefs.getInt("good_calls", 0) >= 3 && !prefs.getBoolean("trial_hint", false)) {
            prefs.edit().putBoolean("trial_hint", true).apply()
            if (snackbar.say(context.getString(R.string.nudge_trial_guest), context.getString(R.string.sign_in)) == androidx.compose.material3.SnackbarResult.ActionPerformed) onSignIn()
            return@LaunchedEffect
        }
        // The app has no call rating, so a call of ten minutes or more stands in for "rated up".
        goodCall = wasHearted || seconds >= 600
        offerCard()
    }
    // While searching: after a real wait in a busy queue, one quiet true line (never a dialog).
    val contended by engageVm.contended.collectAsStateWithLifecycle()
    var searchLine by remember { mutableStateOf(false) }
    LaunchedEffect(state.phase is CallPhase.Searching, premium.active) {
        searchLine = false
        if (state.phase !is CallPhase.Searching || premium.active) return@LaunchedEffect
        var waited = 0
        while (state.phase is CallPhase.Searching) {
            kotlinx.coroutines.delay(1000)
            waited++
            if (moments.decide(app.talklive.engage.PlusMoment.Search, app.talklive.engage.MomentContext(premium = premium.active, inCall = inCallNow, waitedSec = waited, contended = contended)).ok) {
                moments.onShown(app.talklive.engage.PlusMoment.Search)
                searchLine = true
                return@LaunchedEffect
            }
        }
    }
    // TalkLive's posts: Home shows the latest (fetched once per app open); the news screen loads when opened.
    val postsVm: app.talklive.ui.posts.PostsViewModel = hiltViewModel()
    val postsState by postsVm.state.collectAsStateWithLifecycle()
    var showNews by remember { mutableStateOf(false) }
    // Also when the connection comes back: a post that failed to load at a cold start shows up then.
    LaunchedEffect(connected) { if (connected) postsVm.loadOnce() }
    if (showNews) androidx.compose.ui.window.Dialog(
        onDismissRequest = { showNews = false },
        properties = androidx.compose.ui.window.DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false),
    ) { app.talklive.ui.posts.NewsScreen(postsVm, onBack = { showNews = false }) }

    // Someone wearing a Plus face without Plus gets a free one (spec 8), here too and not only on the server.
    LaunchedEffect(animal, premium.ended, premium.look) {
        if (premium.ended && !premium.look && app.talklive.ui.animals.isPlusFace(animal)) vm.setAnimal(app.talklive.ui.animals.freeFaceFor(animal))
    }

    // Likes: a mutual like is "It's a match!"; after a call or chat ends, a soft ask to like the person.
    var match by remember { mutableStateOf<app.talklive.social.Person?>(null) }
    LaunchedEffect(Unit) { social.likeMatches.collect { match = it } }
    match?.let { m ->
        app.talklive.ui.social.MatchDialog(
            m, animal,
            onCall = { social.call(m) },
            onMessage = { openChat = m.clientId },
            onDismiss = { match = null },
        )
    }
    var lastPartner by remember { mutableStateOf<app.talklive.net.Partner?>(null) }
    var likePrompt by remember { mutableStateOf<app.talklive.net.Partner?>(null) }
    val likedNow by social.liked.collectAsStateWithLifecycle()
    LaunchedEffect(state.phase) {
        val ph = state.phase
        if (ph is CallPhase.Connected) lastPartner = ph.partner
        else if (ph is CallPhase.Idle) {
            val prev = lastPartner
            lastPartner = null
            if (prev != null && prev.clientId.isNotBlank() && prev.clientId !in likedNow && friends.none { it.clientId == prev.clientId }) {
                kotlinx.coroutines.delay(1800)
                likePrompt = prev
            }
        }
    }
    likePrompt?.let { pp ->
        app.talklive.ui.social.PostCallLikeDialog(pp.username, onLike = { social.likePartner(pp.clientId) }, onDismiss = { likePrompt = null })
    }

    away?.let { list ->
        AlertDialog(
            onDismissRequest = { away = null },
            title = { Text(stringResource(R.string.away_title)) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    list.forEach { (p, msgs, called) ->
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            app.talklive.ui.animals.AnimalAvatar(p.animal, p.displayName, 36.dp)
                            Spacer(Modifier.width(10.dp))
                            Column(Modifier.weight(1f)) {
                                Text(p.displayName, style = MaterialTheme.typography.titleSmall, maxLines = 1)
                                Text(
                                    if (called) stringResource(R.string.away_called) else stringResource(R.string.away_msgs, msgs),
                                    style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                            TextButton(onClick = {
                                away = null
                                if (called) social.call(p) else openChat = p.clientId
                            }) { Text(stringResource(if (called) R.string.away_call_back else R.string.away_reply)) }
                        }
                    }
                }
            },
            confirmButton = { TextButton(onClick = { away = null }) { Text(stringResource(R.string.got_it)) } },
        )
    }
    // The free Plus day, when the server grants it.
    var trialUntil by remember { mutableStateOf<Long?>(null) }
    LaunchedEffect(Unit) { engageVm.trials.collect { trialUntil = it } }
    trialUntil?.let {
        AlertDialog(
            onDismissRequest = { trialUntil = null },
            icon = { app.talklive.ui.components.GiftIcon(44.dp) },
            title = { Text(stringResource(R.string.trial_title)) },
            text = { Text(stringResource(R.string.trial_body)) },
            confirmButton = { TextButton(onClick = { trialUntil = null }) { Text(stringResource(R.string.trial_ok)) } },
        )
    }
    LaunchedEffect(Unit) {
        engageVm.moments.collect { m ->
            // Celebrations wait for a quiet moment: never over a call or a search.
            if (state.phase !is CallPhase.Idle) return@collect
            snackbar.say(
                when (m) {
                    is app.talklive.engage.EngageMoment.StreakUp -> context.getString(R.string.moment_streak, m.days)
                    is app.talklive.engage.EngageMoment.NewStamp ->
                        context.getString(R.string.moment_stamp, app.talklive.ui.social.flag(m.countryCode) ?: "", app.talklive.ui.engage.countryName(m.countryCode))
                },
            )
        }
    }

    // The first time someone reaches Home: a friendly ask to turn notifications
    // on (once), then the system prompt. Settings > Notifications has the rest.
    val notifPermission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (!granted) app.talklive.ui.profile.openSystemNotificationSettings(context)
    }
    var notifPrompt by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) {
        val prefs = context.getSharedPreferences("ui", android.content.Context.MODE_PRIVATE)
        if (prefs.getBoolean("notif_prompted", false)) return@LaunchedEffect
        if (androidx.core.app.NotificationManagerCompat.from(context).areNotificationsEnabled()) return@LaunchedEffect
        kotlinx.coroutines.delay(1500)
        prefs.edit().putBoolean("notif_prompted", true).putBoolean("asked_notifications", true).apply()
        notifPrompt = true
    }
    if (notifPrompt) {
        androidx.compose.material3.AlertDialog(
            onDismissRequest = { notifPrompt = false },
            icon = { androidx.compose.material3.Icon(androidx.compose.material.icons.Icons.Rounded.Notifications, null, tint = MaterialTheme.colorScheme.primary) },
            title = { Text(stringResource(R.string.notif_prompt_title), textAlign = androidx.compose.ui.text.style.TextAlign.Center) },
            text = { Text(stringResource(R.string.notif_prompt_body), textAlign = androidx.compose.ui.text.style.TextAlign.Center) },
            confirmButton = {
                androidx.compose.material3.Button(onClick = {
                    notifPrompt = false
                    if (Build.VERSION.SDK_INT >= 33) notifPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
                    else app.talklive.ui.profile.openSystemNotificationSettings(context)
                }) { Text(stringResource(R.string.notif_prompt_yes)) }
            },
            dismissButton = { androidx.compose.material3.TextButton(onClick = { notifPrompt = false }) { Text(stringResource(R.string.notif_prompt_no)) } },
        )
    }

    fun begin() {
        CallService.start(context)
        vm.start()
    }

    // Whatever needs the microphone runs once it is allowed.
    var afterMic by remember { mutableStateOf<(() -> Unit)?>(null) }
    val permissions = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { result ->
        val mic = result[Manifest.permission.RECORD_AUDIO]
            ?: (ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED)
        if (mic) afterMic?.invoke() else micDenied = true
        afterMic = null
    }

    fun withMic(action: () -> Unit) {
        val needed = buildList {
            if (ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                add(Manifest.permission.RECORD_AUDIO)
            }
            // Bluetooth is only asked for when a Bluetooth headset is connected right now
            // (listing devices needs no permission); notifications are asked for on Home.
            if (Build.VERSION.SDK_INT >= 31 &&
                ContextCompat.checkSelfPermission(context, Manifest.permission.BLUETOOTH_CONNECT) != PackageManager.PERMISSION_GRANTED &&
                context.getSystemService(android.media.AudioManager::class.java).getDevices(android.media.AudioManager.GET_DEVICES_OUTPUTS).any {
                    it.type == android.media.AudioDeviceInfo.TYPE_BLUETOOTH_SCO || it.type == android.media.AudioDeviceInfo.TYPE_BLUETOOTH_A2DP ||
                        it.type == android.media.AudioDeviceInfo.TYPE_BLE_HEADSET
                }
            ) add(Manifest.permission.BLUETOOTH_CONNECT)
        }
        if (needed.isEmpty()) action() else { afterMic = action; permissions.launch(needed.toTypedArray()) }
    }
    val mode by vm.mode.collectAsStateWithLifecycle()
    // A text chat needs no microphone and no call service.
    val onStart: () -> Unit = { if (mode == CallMode.Chat) { vm.start() } else withMic(::begin) }

    // A home-screen shortcut asked for a call or chat.
    val launch by app.talklive.data.LaunchActions.pending.collectAsStateWithLifecycle()
    LaunchedEffect(launch, connected) {
        val a = launch ?: return@LaunchedEffect
        if (!connected || state.phase !is CallPhase.Idle) return@LaunchedEffect
        app.talklive.data.LaunchActions.pending.value = null
        tab = MainTab.Talk
        if (a == app.talklive.data.LaunchActions.Action.Chat) { vm.setMode(CallMode.Chat); vm.start() }
        else { vm.setMode(CallMode.Talk); withMic(::begin) }
    }

    // A tapped notification: open the chat it is about, or the requests list.
    val openTarget by app.talklive.data.LaunchActions.open.collectAsStateWithLifecycle()
    LaunchedEffect(openTarget) {
        val target = openTarget ?: return@LaunchedEffect
        app.talklive.data.LaunchActions.open.value = null
        if (target.startsWith("chat:")) { tab = MainTab.Friends; openChat = target.removePrefix("chat:") }
        else if (target == "requests") tab = MainTab.Friends
    }

    val noticeText = state.notice?.let { n ->
        when (n) {
            is CallNotice.PartnerLeft -> stringResource(if (n.dropped) R.string.partner_dropped else R.string.partner_left, n.name)
            // The server's reason is a website i18n key; the ones the app has words for are mapped.
            is CallNotice.Refused -> if (n.reason == "searchTooFast") stringResource(R.string.search_too_fast) else n.reason
            is CallNotice.CallEnded -> stringResource(R.string.call_ended, n.name)
            CallNotice.Silence -> stringResource(R.string.silence_ended)
        }
    }
    LaunchedEffect(state.notice) {
        val n = state.notice ?: return@LaunchedEffect
        // Always said out loud, so a stranger leaving is never a silent jump to the next search.
        if (noticeText != null) snackbar.say(noticeText)
        vm.dismissNotice()
    }

    val inCall = state.phase !is CallPhase.Idle
    // Back on a live voice call shrinks it to a bar at the top, so the rest of
    // the app can be used while talking; tapping the bar brings it back.
    var callMinimized by rememberSaveable { mutableStateOf(false) }
    val liveVoice = state.phase is CallPhase.Connected && state.mode == CallMode.Talk
    LaunchedEffect(liveVoice) { if (!liveVoice) callMinimized = false }
    val showFullCall = inCall && !callMinimized
    val onlinePeople by vm.onlinePeople.collectAsStateWithLifecycle()
    var filtersBeforeFindIn by remember { mutableStateOf<app.talklive.engage.Filters?>(null) }
    LaunchedEffect(inCall) {
        if (!inCall) filtersBeforeFindIn?.let { engageVm.setFilters(it); filtersBeforeFindIn = null }
    }
    val game by vm.game.collectAsStateWithLifecycle()
    var showGames by remember { mutableStateOf(false) }
    // A game that starts opens the board on both phones.
    LaunchedEffect(game.stage) {
        if (game.friendId != null) return@LaunchedEffect
        if (game.stage == app.talklive.game.Stage.Playing || game.stage == app.talklive.game.Stage.Waiting) showGames = true
        if (game.stage == app.talklive.game.Stage.Idle && !game.declined) showGames = false
    }
    LaunchedEffect(inCall) { if (!inCall) showGames = false }
    // Back: a call or search asks first; the home tabs need two presses to exit.
    var confirmLeave by remember { mutableStateOf(false) }
    var lastBackAt by remember { mutableStateOf(0L) }
    val activity = context as? android.app.Activity
    val backScope = androidx.compose.runtime.rememberCoroutineScope()
    androidx.activity.compose.BackHandler(enabled = !showFullCall && openChat == null) {
        val now = System.currentTimeMillis()
        if (tab != MainTab.Talk) tab = MainTab.Talk
        else if (now - lastBackAt < 2000) activity?.finish()
        else { lastBackAt = now; backScope.launch { snackbar.say(context.getString(R.string.press_back_exit)) } }
    }
    androidx.activity.compose.BackHandler(enabled = showFullCall) {
        if (liveVoice) {
            callMinimized = true
        } else confirmLeave = true
    }
    if (confirmLeave && inCall) {
        val live = state.phase is CallPhase.Connected || state.friendCall
        androidx.compose.material3.AlertDialog(
            onDismissRequest = { confirmLeave = false },
            title = { Text(stringResource(if (live) (if (state.mode == CallMode.Chat) R.string.leave_chat_q else R.string.leave_call_q) else R.string.stop_search_q)) },
            confirmButton = { TextButton(onClick = { confirmLeave = false; vm.end() }) { Text(stringResource(if (live) R.string.leave else R.string.tap_to_stop), color = app.talklive.ui.theme.DangerText) } },
            dismissButton = { TextButton(onClick = { confirmLeave = false }) { Text(stringResource(R.string.stay)) } },
        )
    }
    val scope = androidx.compose.runtime.rememberCoroutineScope()
    val onNext: () -> Unit = { vm.next() }

    val barShown = inCall && callMinimized && state.phase is CallPhase.Connected
    // Not on the line yet (the app just came back, a weak network): a friendly "Connecting..."
    // bar after a short beat, so a quick reconnect stays invisible.
    var homeRefreshing by remember { mutableStateOf(false) }
    var connectingWait by remember { mutableStateOf(false) }
    LaunchedEffect(connected) { if (connected) connectingWait = false else { kotlinx.coroutines.delay(600); connectingWait = true } }
    val connectingShown = connectingWait && !connected && !showFullCall
    Scaffold(
        containerColor = MaterialTheme.colorScheme.background,
        // The minimised call, like WhatsApp: a slim strip across the very top,
        // the app pushed down beneath it rather than covered.
        topBar = {
          Column {
            AnimatedVisibility(
                visible = connectingShown,
                enter = androidx.compose.animation.expandVertically(tween(240)) + fadeIn(tween(200)),
                exit = androidx.compose.animation.shrinkVertically(tween(200)) + fadeOut(tween(160)),
            ) { app.talklive.ui.components.ConnectingBar(insets = !barShown) }
            AnimatedVisibility(
                visible = barShown,
                enter = androidx.compose.animation.expandVertically(tween(280)) + fadeIn(tween(200)),
                exit = androidx.compose.animation.shrinkVertically(tween(240)) + fadeOut(tween(160)),
            ) {
                (state.phase as? CallPhase.Connected)?.let { live ->
                    app.talklive.ui.call.MiniCallBar(
                        partner = live.partner, sinceMs = live.sinceMs, muted = state.muted,
                        onOpen = { callMinimized = false }, onMute = vm::toggleMute, onEnd = vm::end,
                    )
                }
            }
          }
        },
        bottomBar = {
            AnimatedVisibility(
                visible = !showFullCall,
                enter = slideInVertically { it } + fadeIn(),
                exit = slideOutVertically { it } + fadeOut(),
            ) {
                TabBar(
                    // Chats opens from the Friends screen, so Friends stays lit there.
                    selected = if (tab == MainTab.Chats) MainTab.Friends else tab,
                    // Filters is an action: it opens the sheet and leaves the current screen as it is.
                    onSelect = { if (it == MainTab.Filters) showFilters = true else tab = it },
                    badges = mapOf(MainTab.Friends to requests.size + totalUnread, MainTab.Filters to filters.activeCount),
                    profileIcon = { on ->
                        app.talklive.ui.components.PlusRing(premium.ring, 26.dp, alive = premium.active) {
                            app.talklive.ui.animals.AnimalAvatar(
                                app.talklive.ui.animals.ownFace(animal, premium.ended, premium.look), account?.nickname, 26.dp,
                                Modifier.clip(androidx.compose.foundation.shape.CircleShape)
                                    .then(if (on) Modifier.border(2.dp, MaterialTheme.colorScheme.primary, androidx.compose.foundation.shape.CircleShape) else Modifier),
                            )
                        }
                    },
                )
            }
        },
    ) { pad ->
        Box(
            Modifier.fillMaxSize()
                .padding(top = if (barShown || connectingShown) pad.calculateTopPadding() else 0.dp, bottom = if (showFullCall) 0.dp else pad.calculateBottomPadding())
                // Under the call strip, screens must not add the status bar again.
                .then(if (barShown || connectingShown) Modifier.consumeWindowInsets(androidx.compose.foundation.layout.WindowInsets.Companion.statusBars) else Modifier),
        ) {
            val homeAutoConnect by vm.autoConnect.collectAsStateWithLifecycle()
            AnimatedContent(
                targetState = tab,
                transitionSpec = { fadeIn(tween(220)) togetherWith fadeOut(tween(120)) },
                label = "tab",
            ) { t ->
                when (t) {
                    MainTab.Talk -> HomeScreen(
                        connected = connected,
                        visitors = visitors,
                        animal = app.talklive.ui.animals.ownFace(animal, premium.ended, premium.look),
                        name = account?.nickname,
                        dark = dark,
                        progress = levelProgress,
                        onRewards = { showRewards = true },
                        latestPost = postsState.posts.firstOrNull(),
                        onNews = { showNews = true },
                        onStart = onStart,
                        onToggleTheme = vm::toggleTheme,
                        onProfile = { tab = MainTab.Profile },
                        mode = mode,
                        onMode = vm::setMode,
                        engage = engage,
                        filtersActive = filters.activeCount,
                        onStreak = { showStreak = true },
                        // Everyone can filter by interests and 2 countries (as on the website);
                        // gender and more countries open Plus from inside the sheet.
                        onFilters = { showFilters = true },
                        premium = premium.active,
                        ring = premium.ring,
                        onPlus = { openPlus("home") },
                        refreshing = homeRefreshing,
                        onRefresh = { homeRefreshing = true; scope.launch { social.refresh(); homeRefreshing = false } },
                        plusCard = plusCard,
                        onPlusCard = { plusCard?.let { c -> moments.onTapped(c.moment); plusCard = null; openPlus(if (c.moment == app.talklive.engage.PlusMoment.Pass) "card_pass" else "card") } },
                        onPlusCardClose = { plusCard?.let { c -> moments.onDismissed(c.moment) }; plusCard = null },
                        online = onlinePeople,
                        autoConnect = homeAutoConnect,
                        onAutoConnect = vm::setAutoConnect,
                        onFindIn = { code ->
                            // Look for someone in that country for this search only;
                            // the person's own filters come back when it ends (it
                            // used to be saved as a filter, which looked automatic).
                            if (filtersBeforeFindIn == null) filtersBeforeFindIn = filters
                            engageVm.setFilters(filters.copy(includeCountries = listOf(code), excludeCountries = filters.excludeCountries - code))
                            scope.launch { snackbar.say(context.getString(R.string.finding_in, app.talklive.ui.engage.countryName(code))) }
                            onStart()
                        },
                    )
                    // Chats live inside Friends now; an old route here shows Friends.
                    MainTab.Chats -> FriendsScreen(
                        social, onOpenChat = { openChat = it }, onStartTalking = { tab = MainTab.Talk },
                        onPlus = { openPlus("history", app.talklive.ui.engage.PlusWhy(app.talklive.ui.engage.PlusReason.History)) },
                        callLogEnabled = true,
                    )
                    MainTab.Friends -> FriendsScreen(
                        social, onOpenChat = { openChat = it }, onStartTalking = { tab = MainTab.Talk },
                        onPlus = { openPlus("history", app.talklive.ui.engage.PlusWhy(app.talklive.ui.engage.PlusReason.History)) },
                        callLogEnabled = true,
                    )
                    MainTab.History -> FriendsScreen(
                        social, onOpenChat = { openChat = it }, onStartTalking = { tab = MainTab.Talk },
                        onPlus = { openPlus("history", app.talklive.ui.engage.PlusWhy(app.talklive.ui.engage.PlusReason.History)) },
                        pane = FriendsPane.History,
                    )
                    // Filters is an action on the bar, never a screen of its own.
                    MainTab.Filters -> Unit
                    MainTab.Profile -> ProfileScreen(onSignIn = onSignIn)
                }
            }
        }
        // Minimising: the call collapses up into the green strip at the top,
        // turning green on the way, and grows back out of it when opened.
        // Ending a call just fades.
        val toBar = callMinimized && inCall
        AnimatedVisibility(
            visible = showFullCall,
            enter = if (inCall) androidx.compose.animation.expandVertically(spring(dampingRatio = 0.86f, stiffness = 380f), expandFrom = androidx.compose.ui.Alignment.Top) + fadeIn(tween(160))
                else scaleIn(tween(320), initialScale = 0.92f) + fadeIn(tween(240)),
            exit = if (toBar) androidx.compose.animation.shrinkVertically(spring(dampingRatio = 0.9f, stiffness = 420f), shrinkTowards = androidx.compose.ui.Alignment.Top) + fadeOut(tween(180, delayMillis = 140))
                else fadeOut(tween(220)),
        ) {
            val level by vm.remoteLevel.collectAsStateWithLifecycle()
            val chatMessages by vm.chat.collectAsStateWithLifecycle()
            // 0 = the call, 1 = the bar: a green wash grows as it collapses.
            val toGreen by transition.animateFloat(transitionSpec = { tween(260) }, label = "toBar") { st ->
                if (st == androidx.compose.animation.EnterExitState.Visible || !toBar) 0f else 1f
            }
            Box(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background)
                .drawWithContent { drawContent(); if (toGreen > 0f) drawRect(Color(0xFF1F8F4E).copy(alpha = toGreen)) }
                .clip(RoundedCornerShape(bottomStart = (toGreen * 28).dp, bottomEnd = (toGreen * 28).dp))) {
                val partnerId = (state.phase as? CallPhase.Connected)?.partner?.clientId
                    ?: (state.phase as? CallPhase.Connecting)?.partner?.clientId
                val friendStatus = when {
                    partnerId == null -> FriendStatus.None
                    friends.any { it.clientId == partnerId } -> FriendStatus.Friends
                    partnerId in sent -> FriendStatus.Requested
                    else -> FriendStatus.None
                }
                val autoConnect by vm.autoConnect.collectAsStateWithLifecycle()
                val voiceBands by vm.voiceBands.collectAsStateWithLifecycle()
                if (state.mode == CallMode.Chat) TextChatScreen(
                    state = state,
                    messages = chatMessages,
                    myAnimal = animal,
                    friendStatus = friendStatus,
                    icebreakers = vm::icebreakers,
                    onSend = vm::sendChat,
                    onSendGif = vm::sendGif,
                    onTyping = vm::typing,
                    onReact = vm::reactToMessage,
                    onAddFriend = { partnerId?.let { social.sendRequest(it) } },
                    onRequestPending = { scope.launch { snackbar.say(context.getString(R.string.waiting_accept, (state.phase as? CallPhase.Connected)?.partner?.username ?: "")) } },
                    onReport = vm::report,
                    onNext = onNext,
                    // The X asks first, like Back (a stray tap or key press used to end the chat).
                    onEnd = { if (state.phase is CallPhase.Connected) confirmLeave = true else vm.end() },
                    onGames = { showGames = true },
                    onSwitchToVoice = { withMic { vm.inviteVoice() } },
                ) else if (state.friendCall && (state.phase is CallPhase.Connecting || state.phase is CallPhase.Connected)) {
                    // A call with a friend is private: its own simple screen, not the stranger one.
                    val fp = (state.phase as? CallPhase.Connected)?.partner ?: (state.phase as? CallPhase.Connecting)?.partner
                    app.talklive.ui.social.FriendCallActiveScreen(
                        name = fp?.let { p -> social.person(p.clientId)?.displayName ?: p.username } ?: "",
                        animal = fp?.animal,
                        connected = state.phase is CallPhase.Connected,
                        sinceMs = (state.phase as? CallPhase.Connected)?.sinceMs,
                        muted = state.muted,
                        speakerOn = state.speakerOn,
                        partnerMuted = state.partnerMuted,
                        remoteLevel = { level },
                        onMute = vm::toggleMute,
                        onSpeaker = vm::toggleSpeaker,
                        onEnd = vm::end,
                        bands = { voiceBands },
                        onMessage = fp?.let { p -> { callMinimized = true; tab = MainTab.Friends; openChat = p.clientId } },
                        onGame = { showGames = true },
                    )
                } else CallScreen(
                    state = state,
                    connected = connected,
                    myAnimal = animal,
                    remoteLevel = { level },
                    friendStatus = when {
                        partnerId == null -> FriendStatus.None
                        friends.any { it.clientId == partnerId } -> FriendStatus.Friends
                        partnerId in sent -> FriendStatus.Requested
                        else -> FriendStatus.None
                    },
                    onAddFriend = { partnerId?.let { social.sendRequest(it) } },
                    reactions = vm.reactions,
                    onReact = vm::react,
                    chat = chatMessages,
                    onSendChat = { vm.sendChat(it) },
                    onSendGif = vm::sendGif,
                    onTyping = vm::typing,
                    icebreaker = { vm.icebreakers(1).firstOrNull() },
                    onGames = { showGames = true },
                    onNext = onNext,
                    onEnd = vm::end,
                    onMute = vm::toggleMute,
                    onSpeaker = vm::toggleSpeaker,
                    onReport = vm::report,
                    onWrongMatch = {
                        vm.wrongMatch()
                        scope.launch { snackbar.say(context.getString(R.string.wrong_match_thanks)) }
                    },
                    autoConnect = autoConnect,
                    onAutoConnect = vm::setAutoConnect,
                    bands = { voiceBands },
                    premium = premium.active,
                    onWidenSearch = vm::widenSearch,
                    searchLine = if (searchLine && !premium.active) ({
                        app.talklive.ui.engage.PlusSearchLine(
                            onTap = { moments.onTapped(app.talklive.engage.PlusMoment.Search); openPlus("search", app.talklive.ui.engage.PlusWhy(app.talklive.ui.engage.PlusReason.Priority)) },
                            onDismiss = { searchLine = false; moments.onDismissed(app.talklive.engage.PlusMoment.Search) },
                        )
                    }) else null,
                    noiseSuppression = vm.noiseSuppression.collectAsStateWithLifecycle().value,
                    onNoiseSuppression = vm::setNoiseSuppression,
                    onProblem = { engageVm.sendFeedback("[call] $it", problem = true) },
                )
                val connectedPartner = (state.phase as? CallPhase.Connected)?.partner
                app.talklive.ui.components.PlusEntrance(connectedPartner?.clientId, connectedPartner?.premium == true)
                app.talklive.ui.call.FilmMatchBanner(filmMatch, Modifier.align(Alignment.TopCenter))
                SilenceBanner(state.silenceEndsAt, onStillHere = vm::stillHere, modifier = Modifier.align(Alignment.TopCenter))
            }
        }
    }

    // Switching a text chat to voice.
    state.voiceInviteFrom?.let { who ->
        AlertDialog(
            onDismissRequest = { vm.answerVoiceInvite(false) },
            icon = { Icon(androidx.compose.material.icons.Icons.Rounded.Call, null, tint = MaterialTheme.colorScheme.primary) },
            title = { Text(stringResource(R.string.voice_invite_title, who)) },
            text = { Text(stringResource(R.string.voice_invite_body)) },
            confirmButton = { TextButton(onClick = { withMic { vm.answerVoiceInvite(true) } }) { Text(stringResource(R.string.accept)) } },
            dismissButton = { TextButton(onClick = { vm.answerVoiceInvite(false) }) { Text(stringResource(R.string.not_now)) } },
        )
    }
    LaunchedEffect(state.voiceInviteDeclined) {
        if (state.voiceInviteDeclined) { snackbar.say(context.getString(R.string.voice_invite_declined)); vm.clearVoiceInviteDeclined() }
    }

    // Mini-games with the person on the call or chat.
    val partnerName = (state.phase as? CallPhase.Connected)?.partner?.username ?: ""
    // A game with a friend from their chat: the same sheet, not tied to a call.
    if (game.friendId != null && game.stage != app.talklive.game.Stage.Invited) {
        app.talklive.ui.game.GameSheet(
            ui = game, partnerName = game.friendName,
            onInvite = vm::inviteGame, onCell = vm::tapCell, onEdge = vm::drawEdge, onRematch = vm::rematch,
            onClose = { vm.leaveGame() },
        )
    }
    if (game.friendId != null && game.stage == app.talklive.game.Stage.Invited) {
        app.talklive.ui.game.GameInviteDialog(game.kind, game.friendName, onAccept = { vm.acceptGame() }, onDecline = vm::declineGame)
    }
    if (game.friendId == null && showFullCall && showGames) {
        app.talklive.ui.game.GameSheet(
            ui = game, partnerName = partnerName,
            onInvite = vm::inviteGame, onCell = vm::tapCell, onEdge = vm::drawEdge, onRematch = vm::rematch,
            onClose = { vm.leaveGame(); showGames = false },
        )
    }
    // Shown over the sheet too: with the sheet open there is no other way to answer.
    if (game.friendId == null && inCall && game.stage == app.talklive.game.Stage.Invited) {
        app.talklive.ui.game.GameInviteDialog(game.kind, partnerName, onAccept = { vm.acceptGame(); showGames = true }, onDecline = vm::declineGame)
    }

    // After a call: how was it?
    androidx.compose.animation.AnimatedVisibility(
        visible = state.ratePrompt != null && state.phase !is CallPhase.Connected,
        enter = slideInVertically { it } + fadeIn(),
        exit = slideOutVertically { it } + fadeOut(),
        modifier = Modifier.fillMaxSize().wrapContentHeight(Alignment.Bottom),
    ) {
        var shown by remember { mutableStateOf(state.ratePrompt) }
        LaunchedEffect(state.ratePrompt) { if (state.ratePrompt != null) shown = state.ratePrompt }
        shown?.let {
            RateCard(
                it.name, onRate = vm::rate, onDismiss = vm::dismissRating,
                modifier = Modifier.navigationBarsPadding().padding(start = 16.dp, end = 16.dp, bottom = if (inCall) 150.dp else 96.dp),
            )
        }
    }

    // Both hearted each other.
    if (state.mutualHeart) {
        val p = (state.phase as? CallPhase.Connected)?.partner
        MutualHeartOverlay(
            name = p?.username ?: "them",
            canAddFriend = p != null && friends.none { it.clientId == p.clientId } && p.clientId !in sent,
            onAddFriend = { p?.let { social.sendRequest(it.clientId) } },
            onDismiss = vm::dismissMutualHeart,
        )
    }

    // A friend left a random chat: carry on in their inbox thread.
    LaunchedEffect(state.continueChatWith) { state.continueChatWith?.let { tab = MainTab.Friends; openChat = it } }

    // A conversation slides in over the tabs.
    AnimatedVisibility(
        visible = openChat != null && !showFullCall,
        enter = slideInHorizontally(tween(320)) { it } + fadeIn(tween(200)),
        exit = slideOutHorizontally(tween(260)) { it } + fadeOut(tween(200)),
    ) {
        var shown by remember { mutableStateOf(openChat) }
        LaunchedEffect(openChat) { if (openChat != null) shown = openChat }
        shown?.let { ChatScreen(social, it, onBack = { openChat = null }, onPlayGame = { id, name -> vm.playWithFriend(id, name) }) }
    }

    // Friend calls ringing in or out cover everything.
    AnimatedVisibility(
        visible = (incoming != null || outgoing != null) && !inCall,
        enter = fadeIn() + scaleIn(initialScale = 0.94f),
        exit = fadeOut(),
    ) {
        val inc = incoming
        val out = outgoing
        when {
            inc != null -> IncomingCallScreen(
                inc,
                animal = social.person(inc.fromClientId)?.animal,
                onAccept = { withMic { social.answer(true) } },
                onDecline = { social.answer(false) },
                onQuickReply = { text -> social.send(inc.fromClientId, text, null) },
            )
            out != null -> OutgoingCallScreen(out, onCancel = social::cancelCall)
        }
    }

    if (showRewards) app.talklive.ui.rewards.RewardsDialog { showRewards = false }
    app.talklive.ui.rewards.UnlockCelebrationHost(rewardsVm)
    if (showStreak) engage?.let {
        app.talklive.ui.engage.StreakSheet(
            it, onDismiss = { showStreak = false }, premium = premium.active, restoring = engageVm.restoring,
            onRestore = engageVm::restoreStreak, onPlus = { why -> showStreak = false; openPlus("streak", why) },
        )
    }
    if (showFilters) app.talklive.ui.engage.FiltersSheet(filters, premium.active, onApply = engageVm::setFilters, onDismiss = { showFilters = false }, onPlus = { why -> showFilters = false; openPlus("locked", why) }, loadCounts = engageVm::countryCounts,
        voiceCheck = "voiceCheck" in engageVm.flags.collectAsStateWithLifecycle().value)
    // Same favourite film or show as the person who just connected: say so.
    val myFilms by engageVm.films.collectAsStateWithLifecycle()
    val livePartner = (state.phase as? CallPhase.Connected)?.partner
    LaunchedEffect(livePartner?.clientId) {
        filmMatch = null
        val p = livePartner ?: return@LaunchedEffect
        fun key(f: app.talklive.engage.Film) = f.title.lowercase().filter { it.isLetterOrDigit() } + f.year
        val shared = p.films.firstOrNull { f -> myFilms.any { (it.type == f.type && it.id == f.id) || key(it) == key(f) } } ?: return@LaunchedEffect
        kotlinx.coroutines.delay(1200)
        filmMatch = shared.title
        kotlinx.coroutines.delay(7000)
        filmMatch = null
    }
    // Replies from the team to this person's feedback.
    val replies by engageVm.replies.collectAsStateWithLifecycle()
    replies.firstOrNull()?.let { r ->
        AlertDialog(
            onDismissRequest = {},
            icon = { androidx.compose.material3.Icon(androidx.compose.material.icons.Icons.Rounded.ChatBubble, null, tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(34.dp)) },
            title = { Text(stringResource(R.string.feedback_reply_title)) },
            text = {
                androidx.compose.foundation.layout.Column {
                    if (r.feedback.isNotBlank()) Text("“${r.feedback.take(200)}”", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    androidx.compose.foundation.layout.Spacer(androidx.compose.ui.Modifier.height(12.dp))
                    Text(r.message, style = MaterialTheme.typography.bodyLarge)
                }
            },
            confirmButton = { TextButton(onClick = { engageVm.ackReply(r.id) }) { Text(stringResource(R.string.got_it)) } },
        )
    }
    showPlus?.let { from ->
        app.talklive.ui.engage.PlusSheet(
            premium, signedIn = account != null,
            onSignIn = { showPlus = null; onSignIn() },
            onDismiss = { showPlus = null },
            onFreeOption = if (from == "filters") stringResource(R.string.plus_free_filters) to { showPlus = null; showFilters = true } else null,
            // Reached from a limit (locked filter, history, a free feature): lead with the 1-day pass.
            passFirst = from in setOf("locked", "history", "filters", "undo", "likes", "streak", "card_pass"),
            why = plusWhy,
        )
    }

    // A moderator's warning must be read and acknowledged.
    val warnings by vm.warnings.collectAsStateWithLifecycle()
    warnings.firstOrNull()?.let { w ->
        AlertDialog(
            onDismissRequest = {},
            icon = { Icon(androidx.compose.material.icons.Icons.Rounded.Shield, null, tint = MaterialTheme.colorScheme.error) },
            title = { Text(stringResource(R.string.warning_title)) },
            text = { Text(w.message.ifBlank { stringResource(R.string.warning_default) }) },
            confirmButton = { TextButton(onClick = { vm.acknowledgeWarning(w.id) }) { Text(stringResource(R.string.warning_ack)) } },
            properties = androidx.compose.ui.window.DialogProperties(dismissOnBackPress = false, dismissOnClickOutside = false),
        )
    }

    // Maintenance mode: say so instead of searching forever.
    val maintenance by vm.maintenance.collectAsStateWithLifecycle()
    maintenance?.let { msg ->
        Box(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background).padding(32.dp), contentAlignment = Alignment.Center) {
            androidx.compose.foundation.layout.Column(horizontalAlignment = Alignment.CenterHorizontally) {
                androidx.compose.material3.Icon(androidx.compose.material.icons.Icons.Rounded.Build, null, tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(44.dp))
                androidx.compose.foundation.layout.Spacer(Modifier.padding(8.dp))
                Text(stringResource(R.string.maintenance_title), style = MaterialTheme.typography.headlineSmall, color = MaterialTheme.colorScheme.onBackground)
                Text(msg, style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = androidx.compose.ui.text.style.TextAlign.Center)
            }
        }
    }

    if (micDenied) {
        AlertDialog(
            onDismissRequest = { micDenied = false },
            text = { Text(stringResource(R.string.mic_needed)) },
            confirmButton = {
                TextButton(onClick = {
                    micDenied = false
                    context.startActivity(
                        Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null)),
                    )
                }) { Text(stringResource(R.string.open_settings)) }
            },
            dismissButton = { TextButton(onClick = { micDenied = false }) { Text(stringResource(R.string.cancel)) } },
        )
    }

    // Mid-call: another friend calling or messaging shows for two seconds, quietly.
    var miniNote by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(Unit) {
        social.messageEvents.collect { (id, who, text) ->
            // Like a messenger: a quick note unless that chat is already open (or muted).
            if (openChat != id && id !in social.muted.value) { miniNote = "$who: $text"; kotlinx.coroutines.delay(2000); miniNote = null }
        }
    }
    LaunchedEffect(incoming, inCall) {
        val inc = incoming
        if (inCall && inc != null) { miniNote = context.getString(R.string.is_calling, inc.username); kotlinx.coroutines.delay(2000); miniNote = null }
    }
    androidx.compose.foundation.layout.Box(
        androidx.compose.ui.Modifier.fillMaxSize().statusBarsPadding().padding(top = 6.dp),
        contentAlignment = androidx.compose.ui.Alignment.TopCenter,
    ) { app.talklive.ui.call.MiniNote(miniNote) }

    // Premium bundles: the connection effect when a call or chat connects, for both people.
    app.talklive.ui.bundles.BundleConnectionHost(state.phase)

    // This account is open on another device and this phone stepped aside.
    val elsewhere by vm.elsewhere.collectAsStateWithLifecycle()
    if (elsewhere) androidx.compose.foundation.layout.Box(
        androidx.compose.ui.Modifier.fillMaxSize().statusBarsPadding().padding(top = 8.dp, start = 16.dp, end = 16.dp),
        contentAlignment = androidx.compose.ui.Alignment.TopCenter,
    ) {
        androidx.compose.material3.Surface(shape = androidx.compose.foundation.shape.RoundedCornerShape(16.dp), color = MaterialTheme.colorScheme.surfaceVariant, shadowElevation = 6.dp) {
            androidx.compose.foundation.layout.Row(androidx.compose.ui.Modifier.padding(start = 16.dp, end = 8.dp, top = 6.dp, bottom = 6.dp), verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
                Text(stringResource(R.string.open_elsewhere), style = MaterialTheme.typography.bodyMedium, modifier = androidx.compose.ui.Modifier.weight(1f, fill = false).padding(end = 8.dp))
                androidx.compose.material3.Button(onClick = vm::useHere) { Text(stringResource(R.string.use_here)) }
            }
        }
    }

    // A small pill under the top bar: it used to be a wide card over the bar
    // itself, covering the close button and the screen's title.
    androidx.compose.foundation.layout.Box(
        androidx.compose.ui.Modifier.fillMaxSize().statusBarsPadding().padding(top = 64.dp, start = 32.dp, end = 32.dp),
        contentAlignment = androidx.compose.ui.Alignment.TopCenter,
    ) {
        SnackbarHost(snackbar) { data ->
            // Swipe it away sideways or up, like a phone notification.
            val dx = remember(data) { androidx.compose.animation.core.Animatable(0f) }
            val dy = remember(data) { androidx.compose.animation.core.Animatable(0f) }
            val swipeScope = rememberCoroutineScope()
            androidx.compose.material3.Surface(
                shape = androidx.compose.foundation.shape.RoundedCornerShape(percent = 50),
                color = MaterialTheme.colorScheme.inverseSurface.copy(alpha = 0.92f),
                contentColor = MaterialTheme.colorScheme.inverseOnSurface,
                shadowElevation = 2.dp,
                modifier = androidx.compose.ui.Modifier
                    .graphicsLayer {
                        translationX = dx.value; translationY = dy.value
                        alpha = (1f - (kotlin.math.abs(dx.value) / (size.width * 0.8f)) - (-dy.value / 160f)).coerceIn(0f, 1f)
                    }
                    .pointerInput(data) {
                        detectDragGestures(
                            onDragEnd = {
                                swipeScope.launch {
                                    if (kotlin.math.abs(dx.value) > size.width * 0.3f || dy.value < -48f) data.dismiss()
                                    else { launch { dx.animateTo(0f) }; dy.animateTo(0f) }
                                }
                            },
                            onDragCancel = { swipeScope.launch { launch { dx.animateTo(0f) }; dy.animateTo(0f) } },
                        ) { change, drag ->
                            change.consume()
                            swipeScope.launch { dx.snapTo(dx.value + drag.x); dy.snapTo((dy.value + drag.y).coerceAtMost(0f)) }
                        }
                    }
                    .clickable { data.dismiss() },
            ) {
                androidx.compose.foundation.layout.Row(
                    androidx.compose.ui.Modifier.padding(start = 14.dp, end = if (data.visuals.actionLabel != null) 4.dp else 14.dp, top = 4.dp, bottom = 4.dp).heightIn(min = 32.dp),
                    verticalAlignment = androidx.compose.ui.Alignment.CenterVertically,
                ) {
                    Text(data.visuals.message, style = MaterialTheme.typography.bodySmall, maxLines = 2, modifier = androidx.compose.ui.Modifier.weight(1f, fill = false))
                    data.visuals.actionLabel?.let { label ->
                        TextButton(onClick = { data.performAction() }, contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 10.dp)) {
                            Text(label, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.inversePrimary)
                        }
                    }
                }
            }
        }
    }
}

/**
 * Shows one message at a time: a repeat of the one on screen is ignored, and a
 * new one replaces it instead of queueing behind it.
 */
suspend fun SnackbarHostState.say(
    message: String,
    actionLabel: String? = null,
    duration: androidx.compose.material3.SnackbarDuration = if (actionLabel == null) androidx.compose.material3.SnackbarDuration.Short else androidx.compose.material3.SnackbarDuration.Long,
): androidx.compose.material3.SnackbarResult {
    if (currentSnackbarData?.visuals?.message == message) return androidx.compose.material3.SnackbarResult.Dismissed
    currentSnackbarData?.dismiss()
    return showSnackbar(message, actionLabel, withDismissAction = false, duration = duration)
}

/** "No one is talking": a 60 s countdown with "Still here". The server ends the call when it runs out. */
@Composable
private fun SilenceBanner(endsAt: Long?, onStillHere: () -> Unit, modifier: Modifier = Modifier) {
    AnimatedVisibility(
        visible = endsAt != null,
        enter = slideInVertically { -it } + fadeIn(),
        exit = slideOutVertically { -it } + fadeOut(),
        modifier = modifier,
    ) {
        var left by remember { mutableStateOf(0) }
        LaunchedEffect(endsAt) {
            while (endsAt != null) {
                left = ((endsAt - System.currentTimeMillis() + 999) / 1000).toInt().coerceAtLeast(0)
                kotlinx.coroutines.delay(250)
            }
        }
        androidx.compose.material3.Surface(
            shape = RoundedCornerShape(20.dp), color = MaterialTheme.colorScheme.surface, shadowElevation = 6.dp,
            modifier = Modifier.statusBarsPadding().padding(horizontal = 16.dp, vertical = 12.dp),
        ) {
            Row(Modifier.padding(start = 16.dp, end = 8.dp, top = 8.dp, bottom = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(
                    stringResource(R.string.silence_warning, left),
                    style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurface,
                    modifier = Modifier.weight(1f, fill = false),
                )
                Spacer(Modifier.width(8.dp))
                TextButton(onClick = onStillHere) { Text(stringResource(R.string.silence_still_here)) }
            }
        }
    }
}
