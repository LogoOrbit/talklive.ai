package app.talklive.ui.profile

import app.talklive.ui.components.pressable

import androidx.compose.ui.unit.sp
import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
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
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.automirrored.rounded.Logout
import androidx.compose.material.icons.rounded.DarkMode
import androidx.compose.material.icons.rounded.ContentCopy
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.DeleteForever
import androidx.compose.material.icons.rounded.VolumeUp
import androidx.compose.material.icons.rounded.Face
import androidx.compose.material.icons.rounded.Cake
import androidx.compose.material.icons.rounded.GraphicEq
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.layout.width
import androidx.compose.material.icons.rounded.Public
import androidx.compose.material.icons.rounded.Movie
import androidx.compose.material.icons.rounded.NotificationsOff
import androidx.compose.material.icons.rounded.Notifications
import androidx.compose.material.icons.rounded.Favorite
import androidx.compose.material.icons.rounded.CardGiftcard
import androidx.compose.material.icons.rounded.WorkspacePremium
import androidx.compose.material.icons.rounded.Feedback
import androidx.compose.material.icons.rounded.SupportAgent
import androidx.compose.material.icons.rounded.Sync
import androidx.compose.material.icons.rounded.Block
import androidx.compose.material.icons.rounded.ContactMail
import androidx.compose.material.icons.rounded.BugReport
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.AllInclusive
import androidx.compose.material.icons.rounded.DoneAll
import androidx.compose.material.icons.rounded.Vibration
import androidx.compose.material.icons.rounded.Call
import androidx.compose.material.icons.rounded.Tag
import androidx.compose.material.icons.rounded.Visibility
import androidx.compose.material.icons.rounded.Edit
import androidx.compose.material.icons.rounded.Gavel
import androidx.compose.material.icons.rounded.Groups
import androidx.compose.material.icons.rounded.Key
import androidx.compose.material.icons.rounded.Mail
import androidx.compose.material.icons.rounded.Person
import androidx.compose.material.icons.rounded.PrivacyTip
import androidx.compose.material.icons.rounded.Info
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.Shield
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import kotlinx.coroutines.launch
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.talklive.BuildConfig
import app.talklive.R
import app.talklive.ui.animals.AnimalAvatar
import app.talklive.ui.animals.AnimalCaption
import app.talklive.ui.animals.AnimalGrid
import app.talklive.ui.animals.animalById
import app.talklive.ui.badges.BadgeShelf
import app.talklive.ui.badges.TopBadge
import androidx.compose.foundation.layout.offset
import androidx.compose.material.icons.rounded.Star
import app.talklive.ui.components.BrandGradient
import app.talklive.ui.components.ErrorBanner
import app.talklive.ui.components.PrimaryButton
import app.talklive.ui.components.TalkTextField
import app.talklive.ui.theme.Danger

/** The settings pages that open from the Profile list. */
enum class ProfilePage { Privacy, Appearance, Account, Help }

@Composable
fun ProfileScreen(
    onSignIn: () -> Unit,
    vm: ProfileViewModel = hiltViewModel(),
    engageVm: app.talklive.ui.engage.EngageViewModel = hiltViewModel(),
    // Opens a settings page at once (previews and screenshots).
    initialPage: ProfilePage? = null,
) {
    val account by vm.account.collectAsStateWithLifecycle()
    val animal by vm.animal.collectAsStateWithLifecycle()
    val dark by vm.dark.collectAsStateWithLifecycle()
    val context = LocalContext.current
    val snackbar = remember { SnackbarHostState() }
    var youSheet by remember { mutableStateOf<String?>(null) }
    // Edit profile (tab to open on) and the settings page that is open, if any.
    var editTab by rememberSaveable { mutableStateOf<EditTab?>(null) }
    var page by rememberSaveable { mutableStateOf(initialPage) }
    // Why the Plus page was opened, for its headline.
    var plusWhy by remember { mutableStateOf(app.talklive.ui.engage.PlusWhy()) }
    // Where Plus was opened from (a sheet, the avatar picker): Back from Plus returns there.
    var plusBackSheet by remember { mutableStateOf<String?>(null) }
    var plusBackProfile by remember { mutableStateOf<ProfileSheet?>(null) }
    val plusNow by engageVm.premium.collectAsStateWithLifecycle()
    var confirmSignOut by remember { mutableStateOf(false) }
    val scope = androidx.compose.runtime.rememberCoroutineScope()
    LaunchedEffect(vm.saved) {
        vm.saved?.let { snackbar.showSnackbar(it); vm.saved = null }
    }
    fun open(page: String) = context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("${app.talklive.net.ServerConfig.url}/$page")))

    Box(Modifier.fillMaxSize()) {
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).statusBarsPadding().padding(horizontal = 16.dp, vertical = 8.dp),
        ) {
            val premium by engageVm.premium.collectAsStateWithLifecycle()
            val myCover by vm.myCover.collectAsStateWithLifecycle()
            val myBadges by vm.myBadges.collectAsStateWithLifecycle()
            val progress by vm.progress.collectAsStateWithLifecycle()
            val engage by engageVm.engage.collectAsStateWithLifecycle()
            val films by engageVm.films.collectAsStateWithLifecycle()
            val friendIdNow by vm.myFriendId.collectAsStateWithLifecycle()
            var countriesOpen by remember { mutableStateOf(false) }
            // A Plus cover or face is dropped once the server says Plus has ended.
            val shownCover = app.talklive.ui.profile.effectiveCover(myCover, !premium.ended)
            val shownFace = app.talklive.ui.animals.ownFace(animal, premium.ended, premium.look)

            Text(
                stringResource(R.string.tab_profile),
                style = MaterialTheme.typography.headlineMedium,
                color = MaterialTheme.colorScheme.onBackground,
                modifier = Modifier.padding(start = 4.dp, top = 8.dp, bottom = 12.dp),
            )

            // One card on the person's cover: avatar (pencil edits it), name, ID, top badge, level, streak and countries.
            ProfileCard(
                cover = shownCover,
                face = shownFace,
                name = account?.nickname ?: vm.guestName().ifBlank { stringResource(R.string.guest) },
                friendId = friendIdNow ?: animalById(animal)?.trait,
                badges = myBadges,
                progress = progress,
                ring = premium.ring,
                alive = premium.active,
                onEditAvatar = { editTab = EditTab.Avatar },
                onLevel = { youSheet = "rewards" },
                stats = {
                    CardStatChip("\uD83D\uDD25 ${engage?.streak?.count ?: 0}") { youSheet = "passport" }
                    Spacer(Modifier.width(10.dp))
                    val n = engage?.passport?.size ?: 0
                    CardStatChip("\uD83C\uDF0D " + androidx.compose.ui.res.pluralStringResource(R.plurals.countries_talked, n, n)) { countriesOpen = true }
                },
            )
            Spacer(Modifier.height(12.dp))
            PrimaryButton(stringResource(R.string.edit_profile), onClick = { editTab = EditTab.Avatar }, icon = Icons.Rounded.Edit)
            if (account == null) {
                Spacer(Modifier.height(8.dp))
                Text(stringResource(R.string.guest_pitch), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(horizontal = 4.dp))
                Spacer(Modifier.height(8.dp))
                PrimaryButton(stringResource(R.string.sign_in_or_create), onClick = onSignIn)
            }

            // Badges: a one-line header (title, progress, a "visible" switch) over one row that scrolls sideways.
            Spacer(Modifier.height(16.dp))
            Surface(shape = MaterialTheme.shapes.large, color = MaterialTheme.colorScheme.surface) {
                Column(Modifier.fillMaxWidth().padding(start = 16.dp, end = 10.dp, top = 10.dp, bottom = 12.dp)) {
                    val badgesHidden by vm.badgesHidden.collectAsStateWithLifecycle()
                    val all = app.talklive.ui.badges.BADGES
                    val earnedCount = all.count { it.id in myBadges?.earned.orEmpty() }
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text(stringResource(R.string.section_badges), style = MaterialTheme.typography.titleMedium, color = MaterialTheme.colorScheme.onSurface, maxLines = 1)
                            Text(
                                stringResource(R.string.badges_summary, earnedCount, all.size, app.talklive.ui.badges.hoursText(myBadges?.hours ?: 0.0)),
                                style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1,
                                overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis,
                            )
                        }
                        Text(stringResource(R.string.badges_visible), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1)
                        Switch(
                            checked = !badgesHidden,
                            onCheckedChange = { on -> vm.setShowBadges(on) { ok -> if (!ok) vm.saved = context.getString(R.string.t_couldnt_send) } },
                            colors = SwitchDefaults.colors(checkedTrackColor = MaterialTheme.colorScheme.primary),
                            modifier = Modifier.scale(0.8f),
                        )
                    }
                    Spacer(Modifier.height(8.dp))
                    BadgeShelf(myBadges, Modifier.fillMaxWidth(), compact = true)
                }
            }

            // Settings: compact, grouped. The details live on their own pages.
            Spacer(Modifier.height(16.dp))
            Surface(shape = MaterialTheme.shapes.large, color = MaterialTheme.colorScheme.surface) {
                Column {
                    SettingRow(
                        Icons.Rounded.WorkspacePremium, stringResource(R.string.plus),
                        when {
                            !premium.active -> stringResource(R.string.plus_card_pitch)
                            premium.expiresAt != null -> stringResource(R.string.plus_until, java.text.DateFormat.getDateInstance().format(java.util.Date(premium.expiresAt!!)))
                            else -> stringResource(R.string.plus_active)
                        },
                    ) { plusWhy = app.talklive.ui.engage.PlusWhy(); youSheet = "plus" }
                }
            }
            Spacer(Modifier.height(12.dp))
            Surface(shape = MaterialTheme.shapes.large, color = MaterialTheme.colorScheme.surface) {
                Column {
                                    val notifOn = rememberNotificationsAllowed()
                val notifState by vm.notif.state.collectAsStateWithLifecycle()
                val offCount = notifState.values.count { !it }
                    SettingRow(
                        if (notifOn) Icons.Rounded.Notifications else Icons.Rounded.NotificationsOff,
                        stringResource(R.string.notif_settings_title),
                        when { !notifOn -> stringResource(R.string.notif_row_blocked); offCount == 0 -> stringResource(R.string.notif_row_all); else -> stringResource(R.string.notif_row_some) },
                    ) { youSheet = "notifications" }
                    SettingRow(Icons.Rounded.Shield, stringResource(R.string.settings_privacy_safety), null) { page = ProfilePage.Privacy }
                    SettingRow(Icons.Rounded.VolumeUp, stringResource(R.string.settings_appearance_sound), null) { page = ProfilePage.Appearance }
                    SettingRow(Icons.Rounded.Person, stringResource(R.string.section_account), account?.email?.ifBlank { null } ?: account?.username) { page = ProfilePage.Account }
                }
            }
            Spacer(Modifier.height(12.dp))
            Surface(shape = MaterialTheme.shapes.large, color = MaterialTheme.colorScheme.surface) {
                Column {
                    SettingRow(Icons.Rounded.SupportAgent, stringResource(R.string.settings_help), null) { page = ProfilePage.Help }
                    SettingRow(Icons.Rounded.Feedback, stringResource(R.string.news_title), null) { youSheet = "news" }
                    SettingRow(Icons.Rounded.CardGiftcard, stringResource(R.string.invite_title), null) { youSheet = "invite" }
                    SettingRow(Icons.Rounded.AutoAwesome, stringResource(R.string.bundles_title), stringResource(R.string.bundles_row)) { youSheet = "bundles" }
                    SettingRow(Icons.Rounded.Info, stringResource(R.string.about_title), stringResource(R.string.about_row)) { youSheet = "about" }
                }
            }
            // TalkLive on social media: one row of equal grey icons.
            Spacer(Modifier.height(16.dp))
            app.talklive.ui.about.SocialLinksRow(Modifier.fillMaxWidth())
            // Sign out, at the very bottom: asks whether this device or every device.
            if (account != null) {
                Spacer(Modifier.height(20.dp))
                Surface(
                    onClick = { confirmSignOut = true },
                    shape = MaterialTheme.shapes.large,
                    color = Danger.copy(alpha = 0.10f),
                    modifier = Modifier.fillMaxWidth().height(52.dp),
                ) {
                    Row(Modifier.fillMaxSize(), horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.AutoMirrored.Rounded.Logout, null, tint = Danger, modifier = Modifier.size(20.dp))
                        Spacer(Modifier.width(10.dp))
                        Text(stringResource(R.string.sign_out), style = MaterialTheme.typography.titleMedium, color = app.talklive.ui.theme.DangerText)
                    }
                }
            }

            if (editTab != null) EditProfileDialog(
                initialTab = editTab ?: EditTab.Avatar,
                vm = vm, engageVm = engageVm,
                onSignIn = onSignIn,
                onPlus = { why -> plusWhy = app.talklive.ui.engage.PlusWhy(why); plusBackSheet = youSheet; youSheet = "plus-locked" },
                onRewards = { youSheet = "rewards" },
                onClose = { editTab = null },
            )
            if (countriesOpen) CountriesSheet(engage) { countriesOpen = false }

            page?.let { pg ->
                SettingsPageDialog(
                    title = stringResource(when (pg) {
                        ProfilePage.Privacy -> R.string.settings_privacy_safety
                        ProfilePage.Appearance -> R.string.settings_appearance_sound
                        ProfilePage.Account -> R.string.section_account
                        ProfilePage.Help -> R.string.settings_help
                    }),
                    snackbar = snackbar,
                    onBack = { page = null },
                ) {
                    when (pg) {
                        ProfilePage.Privacy -> {
                            Section(stringResource(R.string.section_about)) {
                                                    val myGender by engageVm.myGender.collectAsStateWithLifecycle()
                    val ageGroup by engageVm.ageGroup.collectAsStateWithLifecycle()
                    val flags by engageVm.flags.collectAsStateWithLifecycle()
                    SettingRow(Icons.Rounded.Face, stringResource(R.string.i_am), genderLabel(myGender)) { youSheet = "gender" }
                    SettingRow(Icons.Rounded.Cake, stringResource(R.string.age_group), if (ageGroup == "unspecified") stringResource(R.string.gender_unspecified) else ageGroup) { youSheet = "age" }
                    if ("voiceCheck" in flags) {
                        val voiceOn by engageVm.voiceCheck.collectAsStateWithLifecycle()
                        val voiceView by engageVm.voiceView.collectAsStateWithLifecycle()
                        VoiceCheckRow(
                            on = voiceOn, view = voiceView,
                            onSwitch = { engageVm.setVoiceCheck(it) },
                            onRetry = { scope.launch { vm.saved = context.getString(if (engageVm.retryVoice()) R.string.voice_retry_done else R.string.voice_retry_limit) } },
                            onAppeal = { scope.launch { vm.saved = context.getString(if (engageVm.appealVoice()) R.string.voice_appeal_sent else R.string.voice_appeal_later) } },
                        )
                    }
                            }
                                        val hideStatus by vm.hideStatus.collectAsStateWithLifecycle()
            val acceptCalls by vm.acceptCalls.collectAsStateWithLifecycle()
            val blocked by vm.blocked.collectAsStateWithLifecycle()
            // Calls: how a call starts and who can ring you.
            Section(stringResource(R.string.section_calls)) {
                val autoConnect by vm.autoConnect.collectAsStateWithLifecycle()
                val speakerDefault by vm.speakerDefault.collectAsStateWithLifecycle()
                val acceptCallsC by vm.acceptCalls.collectAsStateWithLifecycle()
                SettingRow(Icons.Rounded.AllInclusive, stringResource(R.string.auto_connect), stringResource(R.string.auto_connect_desc), onClick = { vm.setAutoConnect(!autoConnect) }, trailing = {
                    Switch(checked = autoConnect, onCheckedChange = { vm.setAutoConnect(it) }, colors = SwitchDefaults.colors(checkedTrackColor = MaterialTheme.colorScheme.primary))
                })
                SettingRow(Icons.Rounded.VolumeUp, stringResource(R.string.speaker_default), stringResource(R.string.speaker_default_desc), onClick = { vm.setSpeakerDefault(!speakerDefault) }, trailing = {
                    Switch(checked = speakerDefault, onCheckedChange = { vm.setSpeakerDefault(it) }, colors = SwitchDefaults.colors(checkedTrackColor = MaterialTheme.colorScheme.primary))
                })
                SettingRow(Icons.Rounded.Call, stringResource(R.string.allow_calls), stringResource(R.string.allow_calls_desc), onClick = { vm.setAcceptCalls(!acceptCallsC) }, trailing = {
                    Switch(checked = acceptCallsC, onCheckedChange = { vm.setAcceptCalls(it) }, colors = SwitchDefaults.colors(checkedTrackColor = MaterialTheme.colorScheme.primary))
                })
                val kaCtx = LocalContext.current
                var keepAlive by remember { mutableStateOf(app.talklive.push.KeepAlive.enabled(kaCtx)) }
                val setKeepAlive: (Boolean) -> Unit = { on -> keepAlive = on; app.talklive.push.KeepAlive.set(kaCtx, on) }
                SettingRow(Icons.Rounded.Sync, stringResource(R.string.keep_alive_setting), stringResource(R.string.keep_alive_setting_desc), onClick = { setKeepAlive(!keepAlive) }, trailing = {
                    Switch(checked = keepAlive, onCheckedChange = setKeepAlive, colors = SwitchDefaults.colors(checkedTrackColor = MaterialTheme.colorScheme.primary))
                })
            }

            Section(stringResource(R.string.section_privacy)) {
                SettingRow(Icons.Rounded.Visibility, stringResource(R.string.show_online), stringResource(R.string.show_online_desc), onClick = { vm.setHideStatus(!hideStatus) }, trailing = {
                    Switch(checked = !hideStatus, onCheckedChange = { vm.setHideStatus(!it) }, colors = SwitchDefaults.colors(checkedTrackColor = MaterialTheme.colorScheme.primary))
                })
                val readReceipts by vm.readReceipts.collectAsStateWithLifecycle()
                SettingRow(Icons.Rounded.DoneAll, stringResource(R.string.read_receipts), stringResource(R.string.read_receipts_desc), onClick = { vm.setReadReceipts(!readReceipts) }, trailing = {
                    Switch(checked = readReceipts, onCheckedChange = { vm.setReadReceipts(it) }, colors = SwitchDefaults.colors(checkedTrackColor = MaterialTheme.colorScheme.primary))
                })
                val contactConsent by vm.contactConsent.collectAsStateWithLifecycle()
                SettingRow(Icons.Rounded.ContactMail, stringResource(R.string.contact_save), stringResource(R.string.contact_save_desc), onClick = { vm.setContactConsent(!contactConsent) }, trailing = {
                    Switch(checked = contactConsent, onCheckedChange = { vm.setContactConsent(it) }, colors = SwitchDefaults.colors(checkedTrackColor = MaterialTheme.colorScheme.primary))
                })
                SettingRow(Icons.Rounded.Block, stringResource(R.string.blocked_people), if (blocked.isEmpty()) stringResource(R.string.none) else blocked.size.toString()) {
                    vm.open(ProfileSheet.Blocked)
                }
            }
                        }
                        ProfilePage.Appearance -> {
                                        Section(stringResource(R.string.section_appearance)) {
                val current by vm.theme.collectAsStateWithLifecycle()
                ThemePicker(current, premium.active, onLocked = { plusWhy = app.talklive.ui.engage.PlusWhy(app.talklive.ui.engage.PlusReason.Theme); plusBackSheet = youSheet; youSheet = "plus-locked" }, onPick = vm::setTheme)
                val soundsOn by vm.sounds.collectAsStateWithLifecycle()
                SettingRow(Icons.Rounded.VolumeUp, stringResource(R.string.sounds), stringResource(R.string.sounds_desc), onClick = { vm.setSounds(!soundsOn) }, trailing = {
                    Switch(checked = soundsOn, onCheckedChange = vm::setSounds, colors = SwitchDefaults.colors(checkedTrackColor = MaterialTheme.colorScheme.primary))
                })
                val vibrationOn by vm.vibration.collectAsStateWithLifecycle()
                SettingRow(Icons.Rounded.Vibration, stringResource(R.string.vibration), stringResource(R.string.vibration_desc), onClick = { vm.setVibration(!vibrationOn) }, trailing = {
                    Switch(checked = vibrationOn, onCheckedChange = vm::setVibration, colors = SwitchDefaults.colors(checkedTrackColor = MaterialTheme.colorScheme.primary))
                })
            }
                        }
                        ProfilePage.Account -> {
                            if (account != null) {
                                                Section(stringResource(R.string.section_account)) {
                    SettingRow(Icons.Rounded.Mail, stringResource(R.string.recovery_email), account?.email?.ifBlank { null } ?: stringResource(R.string.not_set)) {
                        vm.open(ProfileSheet.Email)
                    }
                    SettingRow(Icons.Rounded.Key, stringResource(R.string.change_password), null) { vm.open(ProfileSheet.Password) }
                }
                                                Spacer(Modifier.height(16.dp))
                Text(
                    stringResource(R.string.signed_in_as, account!!.email.ifBlank { account!!.username }),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(start = 4.dp, bottom = 8.dp),
                )
                Surface(
                    onClick = { confirmSignOut = true },
                    shape = MaterialTheme.shapes.large,
                    color = MaterialTheme.colorScheme.surface,
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Row(Modifier.padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.AutoMirrored.Rounded.Logout, null, tint = Danger)
                        Spacer(Modifier.size(14.dp))
                        Text(stringResource(R.string.sign_out), style = MaterialTheme.typography.titleMedium, color = app.talklive.ui.theme.DangerText)
                    }
                }
                Spacer(Modifier.height(10.dp))
                Surface(
                    onClick = { vm.open(ProfileSheet.Delete) },
                    shape = MaterialTheme.shapes.large,
                    color = Danger.copy(alpha = 0.12f),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Row(Modifier.padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Rounded.DeleteForever, null, tint = Danger)
                        Spacer(Modifier.size(14.dp))
                        Text(stringResource(R.string.delete_account), style = MaterialTheme.typography.titleMedium, color = app.talklive.ui.theme.DangerText)
                    }
                }
                            } else {
                                Spacer(Modifier.height(16.dp))
                                Text(stringResource(R.string.guest_pitch), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                Spacer(Modifier.height(12.dp))
                                PrimaryButton(stringResource(R.string.sign_in_or_create), onClick = { page = null; onSignIn() })
                            }
                        }
                        ProfilePage.Help -> {
                                        Section(stringResource(R.string.section_safety)) {
                SettingRow(Icons.Rounded.SupportAgent, stringResource(R.string.support_title), stringResource(R.string.support_row)) { youSheet = "support" }
                SettingRow(Icons.Rounded.BugReport, stringResource(R.string.problem_title), null) { youSheet = "problem" }
                SettingRow(Icons.Rounded.Shield, stringResource(R.string.safety_tips), null) { open("safety") }
                SettingRow(Icons.Rounded.Groups, stringResource(R.string.community_guidelines), null) { open("community-guidelines") }
                SettingRow(Icons.Rounded.PrivacyTip, stringResource(R.string.privacy_policy), null) { open("privacy") }
                SettingRow(Icons.Rounded.Gavel, stringResource(R.string.terms), null) { open("terms") }
            }
                        }
                    }
                }
            }

                        when (youSheet) {
                "passport" -> engage?.let { app.talklive.ui.engage.StreakSheet(it, onDismiss = { youSheet = null }, premium = premium.active, restoring = engageVm.restoring, onRestore = engageVm::restoreStreak, onPlus = { plusWhy = it; plusBackSheet = youSheet; youSheet = "plus-locked" }) } ?: run { youSheet = null }
                "films" -> app.talklive.ui.engage.FilmsSheet(engageVm, films, premium.active, onPlus = { plusWhy = app.talklive.ui.engage.PlusWhy(); plusBackSheet = youSheet; youSheet = "plus-locked" }) { youSheet = null }
                "rewards" -> app.talklive.ui.rewards.RewardsDialog { youSheet = null }
                "invite" -> app.talklive.ui.engage.InviteSheet(engageVm) { youSheet = null }
                "notifications" -> NotificationSettingsSheet(vm.notif) { youSheet = null }
                "feedback" -> app.talklive.ui.engage.FeedbackSheet(onSend = { engageVm.sendFeedback(it); vm.saved = context.getString(R.string.feedback_thanks) }) { youSheet = null }
                "problem" -> app.talklive.ui.engage.FeedbackSheet(problem = true, onSend = { engageVm.sendFeedback(it, problem = true); vm.saved = context.getString(R.string.problem_thanks) }) { youSheet = null }
                "news" -> androidx.compose.ui.window.Dialog(
                    onDismissRequest = { youSheet = null },
                    properties = androidx.compose.ui.window.DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false),
                ) { app.talklive.ui.components.SlideInPage { app.talklive.ui.posts.NewsScreen(hiltViewModel(), onBack = { youSheet = null }) } }
                "bundles" -> androidx.compose.ui.window.Dialog(
                    onDismissRequest = { youSheet = null },
                    properties = androidx.compose.ui.window.DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false),
                ) { app.talklive.ui.components.SlideInPage { app.talklive.ui.bundles.BundlesScreen(onBack = { youSheet = null }) } }
                "about" -> androidx.compose.ui.window.Dialog(
                    onDismissRequest = { youSheet = null },
                    properties = androidx.compose.ui.window.DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false),
                ) { app.talklive.ui.components.SlideInPage { app.talklive.ui.about.AboutScreen(onBack = { youSheet = null }) } }
                "support" -> androidx.compose.ui.window.Dialog(
                    onDismissRequest = { youSheet = null },
                    properties = androidx.compose.ui.window.DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false),
                ) { app.talklive.ui.components.SlideInPage { app.talklive.ui.support.SupportScreen(onBack = { youSheet = null }) } }
                "gender" -> ChoiceDialog(stringResource(R.string.i_am), listOf("male", "female", "unspecified"), engageVm.myGender.value, { genderLabel(it) }, { engageVm.setMyGender(it) }) { youSheet = null }
                "age" -> ChoiceDialog(stringResource(R.string.age_group), listOf("18-24", "25-34", "35-44", "45-54", "55+", "unspecified"), engageVm.ageGroup.value, { if (it == "unspecified") stringResource(R.string.gender_unspecified) else it }, { engageVm.setAgeGroup(it) }) { youSheet = null }
                "plus", "plus-locked" -> app.talklive.ui.engage.PlusSheet(premium, signedIn = account != null, onSignIn = { youSheet = null; onSignIn() }, onDismiss = {
                    // Back where Plus was opened from: the sheet or the avatar picker, as it was.
                    val back = plusBackSheet?.takeIf { it != "plus" && it != "plus-locked" }
                    youSheet = back
                    plusBackSheet = null
                    plusBackProfile?.let { vm.open(it) }
                    plusBackProfile = null
                }, onInvite = { youSheet = "invite" }, passFirst = youSheet == "plus-locked", why = plusWhy)
            }

            Text(
                "TalkLive ${BuildConfig.VERSION_NAME}",
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.align(Alignment.CenterHorizontally).padding(vertical = 24.dp),
            )
        }
        SnackbarHost(snackbar, Modifier.align(Alignment.BottomCenter))
    }
    if (confirmSignOut) account?.let { acc ->
        SignOutSheet(
            name = acc.nickname, email = acc.email, animal = animal,
            onCancel = { confirmSignOut = false },
            onSignOut = { all -> confirmSignOut = false; vm.signOut(all) { onSignIn() } },
        )
    }
    // "Signing out…": the moment the server confirms, then the sign-in screen.
    androidx.compose.animation.AnimatedVisibility(vm.signingOut, enter = androidx.compose.animation.fadeIn(), exit = androidx.compose.animation.fadeOut()) {
        Box(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background).clickable(enabled = true) {}, contentAlignment = Alignment.Center) {
            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                androidx.compose.material3.CircularProgressIndicator(Modifier.size(32.dp), strokeWidth = 3.dp)
                Spacer(Modifier.height(16.dp))
                Text(stringResource(R.string.signing_out), style = MaterialTheme.typography.titleMedium, color = MaterialTheme.colorScheme.onBackground)
            }
        }
    }
    vm.sheet?.let { sheet -> ProfileSheetHost(sheet, vm, animal, onSignIn, premium = plusNow.active, look = plusNow.look, lookFace = plusNow.lookFace, onPlus = { vm.close(); plusWhy = app.talklive.ui.engage.PlusWhy(app.talklive.ui.engage.PlusReason.Avatar); plusBackSheet = youSheet; youSheet = "plus-locked" }, tier = vm.progress.collectAsStateWithLifecycle().value?.tier ?: "none", onRewards = { vm.close(); youSheet = "rewards" }) }
}


/** A full-screen settings page: back arrow, title, and the sections in a scroller. */
@Composable
private fun SettingsPageDialog(title: String, snackbar: SnackbarHostState, onBack: () -> Unit, content: @Composable () -> Unit) {
    androidx.compose.ui.window.Dialog(
        onDismissRequest = onBack,
        properties = androidx.compose.ui.window.DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false),
    ) {
        Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
            Box(Modifier.fillMaxSize()) {
                Column(Modifier.fillMaxSize().statusBarsPadding()) {
                    Row(Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                        androidx.compose.material3.IconButton(onClick = onBack) {
                            Icon(Icons.AutoMirrored.Rounded.ArrowBack, stringResource(R.string.back), tint = MaterialTheme.colorScheme.onBackground)
                        }
                        Text(title, style = MaterialTheme.typography.titleLarge, color = MaterialTheme.colorScheme.onBackground)
                    }
                    Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).navigationBarsPadding().padding(horizontal = 16.dp).padding(bottom = 24.dp)) {
                        content()
                    }
                }
                SnackbarHost(snackbar, Modifier.align(Alignment.BottomCenter))
            }
        }
    }
}

/** The countries talked to, as a scrollable list: flag, name and how many times (when the server counts them). */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun CountriesSheet(engage: app.talklive.engage.Engage?, onDismiss: () -> Unit) {
    val rows = remember(engage) {
        (engage?.passport.orEmpty()).map { it to (engage?.passportCounts?.get(it) ?: 0) }
            .sortedWith(compareByDescending<Pair<String, Int>> { it.second }.thenBy { app.talklive.ui.engage.countryName(it.first) })
    }
    ModalBottomSheet(onDismissRequest = onDismiss, containerColor = MaterialTheme.colorScheme.background) {
        Column(Modifier.fillMaxWidth().navigationBarsPadding().padding(horizontal = 20.dp).padding(bottom = 16.dp)) {
            Text(stringResource(R.string.countries_sheet_title), style = MaterialTheme.typography.titleLarge, color = MaterialTheme.colorScheme.onBackground)
            Spacer(Modifier.height(12.dp))
            if (rows.isEmpty()) {
                Text(stringResource(R.string.countries_empty), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            } else androidx.compose.foundation.lazy.LazyColumn(Modifier.fillMaxWidth().heightIn(max = 460.dp)) {
                items(rows.size) { i ->
                    val (cc, count) = rows[i]
                    Row(Modifier.fillMaxWidth().padding(vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text(app.talklive.ui.social.flag(cc) ?: "\uD83C\uDFF3\uFE0F", style = MaterialTheme.typography.headlineSmall)
                        Spacer(Modifier.width(14.dp))
                        Text(app.talklive.ui.engage.countryName(cc), style = MaterialTheme.typography.titleMedium, color = MaterialTheme.colorScheme.onBackground, modifier = Modifier.weight(1f))
                        if (count > 0) Text(stringResource(R.string.country_times, count), style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
        }
    }
}

@Composable
private fun Section(title: String, content: @Composable () -> Unit) {
    Text(
        title.uppercase(),
        style = MaterialTheme.typography.labelMedium,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = Modifier.padding(start = 8.dp, top = 24.dp, bottom = 8.dp),
    )
    Surface(shape = MaterialTheme.shapes.large, color = MaterialTheme.colorScheme.surface) {
        Column { content() }
    }
}

/** The website's four themes as tappable swatches. */
@Composable
private fun ThemePicker(current: app.talklive.ui.theme.AppTheme, premium: Boolean, onLocked: () -> Unit, onPick: (app.talklive.ui.theme.AppTheme) -> Unit) {
    Row(Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 12.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        app.talklive.ui.theme.AppTheme.entries.forEach { t ->
            val a = app.talklive.ui.theme.accentsFor(t)
            val bg = when (t) {
                app.talklive.ui.theme.AppTheme.Light -> androidx.compose.ui.graphics.Color(0xFFEEF1F9)
                app.talklive.ui.theme.AppTheme.Ocean -> androidx.compose.ui.graphics.Color(0xFF03151F)
                app.talklive.ui.theme.AppTheme.Sunset -> androidx.compose.ui.graphics.Color(0xFF1A0B14)
                else -> androidx.compose.ui.graphics.Color(0xFF0B0F1A)
            }
            val selected = t == current
            // Light and Dark are free; Ocean and Sunset come with Plus.
            val locked = !premium && t != app.talklive.ui.theme.AppTheme.Dark && t != app.talklive.ui.theme.AppTheme.Light
            val border by androidx.compose.animation.animateColorAsState(if (selected) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant, label = "theme")
            Column(
                Modifier.weight(1f).clip(RoundedCornerShape(16.dp)).border(if (selected) 2.dp else 1.dp, border, RoundedCornerShape(16.dp))
                    .clickable { if (locked) onLocked() else onPick(t) }.padding(8.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Box(Modifier.fillMaxWidth().height(44.dp).clip(RoundedCornerShape(10.dp)).background(bg), contentAlignment = Alignment.Center) {
                    Box(Modifier.size(22.dp).clip(CircleShape).background(androidx.compose.ui.graphics.Brush.linearGradient(listOf(a.a, a.b))))
                    if (locked) Box(
                        Modifier.align(Alignment.TopEnd).padding(4.dp).size(18.dp).clip(CircleShape).background(androidx.compose.ui.graphics.Color(0xFFF2C14E)),
                        contentAlignment = Alignment.Center,
                    ) { Icon(Icons.Rounded.Lock, null, tint = androidx.compose.ui.graphics.Color(0xFF2B1D00), modifier = Modifier.size(11.dp)) }
                }
                Spacer(Modifier.height(6.dp))
                Text(
                    stringResource(when (t) { app.talklive.ui.theme.AppTheme.Dark -> R.string.theme_dark; app.talklive.ui.theme.AppTheme.Light -> R.string.theme_light; app.talklive.ui.theme.AppTheme.Ocean -> R.string.theme_ocean; app.talklive.ui.theme.AppTheme.Sunset -> R.string.theme_sunset }),
                    style = MaterialTheme.typography.labelMedium,
                    color = if (selected) app.talklive.ui.theme.AccentText else MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
    }
}

@Composable
private fun genderLabel(g: String) = stringResource(
    when (g) { "male" -> R.string.gender_male; "female" -> R.string.gender_female; else -> R.string.gender_unspecified },
)

@Composable
private fun ChoiceDialog(title: String, options: List<String>, current: String, label: @Composable (String) -> String, onPick: (String) -> Unit, onDismiss: () -> Unit) {
    androidx.compose.material3.AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(title) },
        text = {
            Column {
                options.forEach { o ->
                    Row(
                        Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).clickable { onPick(o); onDismiss() }.padding(vertical = 12.dp, horizontal = 4.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        androidx.compose.material3.RadioButton(selected = o == current, onClick = { onPick(o); onDismiss() })
                        Spacer(Modifier.width(8.dp))
                        Text(label(o), style = MaterialTheme.typography.bodyLarge)
                    }
                }
            }
        },
        confirmButton = { androidx.compose.material3.TextButton(onClick = onDismiss) { Text(stringResource(R.string.cancel)) } },
    )
}

private fun settingColor(icon: ImageVector): androidx.compose.ui.graphics.Color {
    return when (icon) {
        Icons.Rounded.Public -> androidx.compose.ui.graphics.Color(0xFF3B82F6)          // passport
        Icons.Rounded.Movie -> androidx.compose.ui.graphics.Color(0xFFF97316)           // films
        Icons.Rounded.Favorite -> androidx.compose.ui.graphics.Color(0xFFEC4899)        // likes
        Icons.Rounded.CardGiftcard -> androidx.compose.ui.graphics.Color(0xFF22C55E)    // invite
        Icons.Rounded.Face -> androidx.compose.ui.graphics.Color(0xFF8B5CF6)            // I am
        Icons.Rounded.Cake -> androidx.compose.ui.graphics.Color(0xFFF59E0B)            // age
        Icons.Rounded.WorkspacePremium -> androidx.compose.ui.graphics.Color(0xFFEAB308)
        Icons.Rounded.GraphicEq -> androidx.compose.ui.graphics.Color(0xFF14B8A6)       // voice check
        Icons.Rounded.Star -> androidx.compose.ui.graphics.Color(0xFFF59E0B)
        Icons.Rounded.Person -> androidx.compose.ui.graphics.Color(0xFF06B6D4)          // display name
        Icons.Rounded.Mail -> androidx.compose.ui.graphics.Color(0xFF0EA5E9)
        Icons.Rounded.Key -> androidx.compose.ui.graphics.Color(0xFF64748B)
        Icons.Rounded.Visibility -> androidx.compose.ui.graphics.Color(0xFF10B981)      // online status
        Icons.Rounded.Sync -> androidx.compose.ui.graphics.Color(0xFF6366F1)            // keep running
        Icons.Rounded.Call -> androidx.compose.ui.graphics.Color(0xFF22C55E)
        Icons.Rounded.Tag -> androidx.compose.ui.graphics.Color(0xFF6366F1)             // friend ID
        Icons.Rounded.Block -> androidx.compose.ui.graphics.Color(0xFFEF4444)
        Icons.Rounded.VolumeUp -> androidx.compose.ui.graphics.Color(0xFFA855F7)
        Icons.Rounded.SupportAgent -> androidx.compose.ui.graphics.Color(0xFF3B82F6)
        Icons.Rounded.Feedback -> androidx.compose.ui.graphics.Color(0xFFF97316)
        Icons.Rounded.Shield -> androidx.compose.ui.graphics.Color(0xFF10B981)
        Icons.Rounded.Groups -> androidx.compose.ui.graphics.Color(0xFF8B5CF6)
        Icons.Rounded.PrivacyTip -> androidx.compose.ui.graphics.Color(0xFF0EA5E9)
        Icons.Rounded.Gavel -> androidx.compose.ui.graphics.Color(0xFF64748B)
        Icons.Rounded.Info -> androidx.compose.ui.graphics.Color(0xFF2A6FE8)
        Icons.Rounded.AutoAwesome -> androidx.compose.ui.graphics.Color(0xFFA855F7)
        else -> androidx.compose.ui.graphics.Color(0xFF2A6FE8)
    }
}

@Composable
private fun SettingRow(
    icon: ImageVector,
    title: String,
    value: String?,
    trailing: (@Composable () -> Unit)? = null,
    valueLines: Int = 2,
    onClick: () -> Unit,
) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = 60.dp).pressable { app.talklive.sound.Tap.soft(); onClick() }.padding(horizontal = 16.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        // Each kind of setting has its own colour, so the list reads at a glance.
        val c = settingColor(icon)
        Box(
            Modifier.size(38.dp).clip(RoundedCornerShape(12.dp)).background(androidx.compose.ui.graphics.Brush.linearGradient(listOf(c, c.copy(alpha = 0.72f)))),
            contentAlignment = Alignment.Center,
        ) { Icon(icon, null, tint = androidx.compose.ui.graphics.Color.White, modifier = Modifier.size(21.dp)) }
        Spacer(Modifier.size(14.dp))
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.titleMedium, color = MaterialTheme.colorScheme.onSurface)
            value?.let {
                Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = valueLines, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis)
            }
        }
        if (trailing != null) trailing() else {
            Icon(Icons.AutoMirrored.Rounded.KeyboardArrowRight, null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

/**
 * Profile > You > Voice check. The switch and everything under it come from
 * the server (it makes the estimate; this phone only measures). When the
 * estimate does not back the gender they picked, they can check again or ask
 * a person to review it.
 */
@OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class)
@Composable
private fun VoiceCheckRow(on: Boolean, view: app.talklive.voice.VoiceCheckView?, onSwitch: (Boolean) -> Unit, onRetry: () -> Unit, onAppeal: () -> Unit) {
    val state = if (on) view?.takeIf { it.on }?.state ?: "pending" else ""
    var text = when (state) {
        "" -> stringResource(R.string.voice_check_desc)
        "none" -> stringResource(R.string.voice_check_no_gender)
        "confirmed" -> stringResource(R.string.voice_check_confirmed)
        "reviewed" -> stringResource(R.string.voice_check_reviewed)
        "unclear" -> stringResource(R.string.voice_check_unclear)
        "mismatch" -> stringResource(R.string.voice_check_mismatch)
        else -> stringResource(R.string.voice_check_pending)
    }
    if (on && view?.disputed == true) text = stringResource(R.string.voice_check_disputed)
    if (on && view?.appeal == "open") text += " " + stringResource(R.string.voice_check_appeal_open)
    SettingRow(
        Icons.Rounded.GraphicEq, stringResource(R.string.voice_check), text,
        valueLines = Int.MAX_VALUE,
        onClick = { onSwitch(!on) },
        trailing = { Switch(checked = on, onCheckedChange = onSwitch, colors = SwitchDefaults.colors(checkedTrackColor = MaterialTheme.colorScheme.primary)) },
    )
    if (on && view != null && view.on && view.stuck) {
        androidx.compose.foundation.layout.FlowRow(
            Modifier.fillMaxWidth().padding(start = 60.dp, end = 12.dp, bottom = 8.dp),
            horizontalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            androidx.compose.material3.TextButton(onClick = onRetry, enabled = view.retriesLeft > 0) {
                Text(stringResource(R.string.voice_check_retry))
            }
            if (view.canAppeal) androidx.compose.material3.TextButton(onClick = onAppeal) {
                Text(stringResource(R.string.voice_check_appeal))
            }
        }
    }
}

/** "Sign out of TalkLive?" with who is signed in, as other apps do. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun SignOutSheet(name: String, email: String, animal: String?, onCancel: () -> Unit, onSignOut: (allDevices: Boolean) -> Unit) {
    ModalBottomSheet(onDismissRequest = onCancel, containerColor = MaterialTheme.colorScheme.background) {
        Column(Modifier.fillMaxWidth().navigationBarsPadding().padding(horizontal = 24.dp).padding(bottom = 20.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            app.talklive.ui.animals.AnimalAvatar(animal, name, 64.dp)
            Spacer(Modifier.height(12.dp))
            Text(stringResource(R.string.sign_out_q, name), style = MaterialTheme.typography.titleLarge, color = MaterialTheme.colorScheme.onBackground, textAlign = androidx.compose.ui.text.style.TextAlign.Center)
            if (email.isNotBlank()) Text(email, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Spacer(Modifier.height(20.dp))
            Surface(onClick = { onSignOut(false) }, shape = MaterialTheme.shapes.large, color = Danger, modifier = Modifier.fillMaxWidth().height(52.dp)) {
                Box(contentAlignment = Alignment.Center) { Text(stringResource(R.string.sign_out_this_device), style = MaterialTheme.typography.labelLarge, color = Color.White) }
            }
            Spacer(Modifier.height(10.dp))
            Surface(
                onClick = { onSignOut(true) }, shape = MaterialTheme.shapes.large, color = Color.Transparent,
                border = androidx.compose.foundation.BorderStroke(1.5.dp, Danger), modifier = Modifier.fillMaxWidth().height(52.dp),
            ) {
                Box(contentAlignment = Alignment.Center) { Text(stringResource(R.string.sign_out_all), style = MaterialTheme.typography.labelLarge, color = app.talklive.ui.theme.DangerText) }
            }
            Spacer(Modifier.height(4.dp))
            androidx.compose.material3.TextButton(onClick = onCancel) { Text(stringResource(R.string.cancel)) }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun ProfileSheetHost(sheet: ProfileSheet, vm: ProfileViewModel, animal: String?, onSignIn: () -> Unit = {}, premium: Boolean = false, onPlus: () -> Unit = {}, look: Boolean = false, lookFace: String? = null, tier: String = "none", onRewards: () -> Unit = {}) {
    val state = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val account by vm.account.collectAsStateWithLifecycle()
    ModalBottomSheet(onDismissRequest = vm::close, sheetState = state, containerColor = MaterialTheme.colorScheme.background) {
        Column(Modifier.fillMaxWidth().navigationBarsPadding().imePadding().verticalScroll(androidx.compose.foundation.rememberScrollState()).padding(horizontal = 20.dp).padding(bottom = 20.dp)) {
            when (sheet) {
                ProfileSheet.Animal -> {
                    var pick by rememberSaveable { mutableStateOf(animal) }
                    SheetTitle(stringResource(R.string.animal_title))
                    AnimalGrid(
                        selected = pick,
                        onSelect = { pick = it },
                        premium = premium,
                        onLocked = onPlus,
                        look = look,
                        lookFace = lookFace,
                        tier = tier,
                        onSpecialLocked = { onRewards() },
                        modifier = Modifier.fillMaxWidth().height(380.dp),
                        contentPadding = PaddingValues(vertical = 8.dp),
                    )
                    AnimalCaption(pick, Modifier.padding(vertical = 12.dp))
                    PrimaryButton(stringResource(R.string.save), onClick = { pick?.let(vm::setAnimal) }, enabled = pick != null)
                }
                ProfileSheet.Blocked -> {
                    val blocked by vm.blocked.collectAsStateWithLifecycle()
                    SheetTitle(stringResource(R.string.blocked_people), stringResource(R.string.blocked_body))
                    if (blocked.isEmpty()) Text(stringResource(R.string.none), color = MaterialTheme.colorScheme.onSurfaceVariant)
                    blocked.forEach { b ->
                        Row(Modifier.fillMaxWidth().padding(vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                            AnimalAvatar(null, b.username, 40.dp)
                            Spacer(Modifier.size(12.dp))
                            Text(b.username, style = MaterialTheme.typography.titleMedium, color = MaterialTheme.colorScheme.onBackground, modifier = Modifier.weight(1f))
                            androidx.compose.material3.TextButton(onClick = { vm.unblock(b.clientId) }) { Text(stringResource(R.string.unblock)) }
                        }
                    }
                }
                ProfileSheet.FriendId -> {
                    val current by vm.myFriendId.collectAsStateWithLifecycle()
                    // Two boxes with a fixed # between them: letters, then numbers on
                    // the number pad. The # cannot be deleted, so nothing gets stuck.
                    var idName by rememberSaveable { mutableStateOf(current.orEmpty().substringBefore('#').filter { it in 'a'..'z' }.take(16)) }
                    var idTag by rememberSaveable { mutableStateOf(current.orEmpty().substringAfter('#', "").filter { it.isDigit() }.take(4)) }
                    val tagFocus = remember { androidx.compose.ui.focus.FocusRequester() }
                    val handle = "$idName#$idTag"
                    val idOk = idName.isNotEmpty() && idTag.isNotEmpty()
                    SheetTitle(stringResource(R.string.your_friend_id), stringResource(R.string.friend_id_rules))
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        androidx.compose.material3.OutlinedTextField(
                            idName,
                            { v -> idName = v.lowercase().filter { it in 'a'..'z' }.take(16); if (v.any { it.isDigit() || it == '#' }) runCatching { tagFocus.requestFocus() } },
                            label = { Text(stringResource(R.string.id_letters)) },
                            singleLine = true, shape = RoundedCornerShape(16.dp), modifier = Modifier.weight(1f),
                            keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(keyboardType = androidx.compose.ui.text.input.KeyboardType.Text, imeAction = ImeAction.Next, autoCorrectEnabled = false),
                            keyboardActions = androidx.compose.foundation.text.KeyboardActions(onNext = { runCatching { tagFocus.requestFocus() } }),
                        )
                        Text("#", style = MaterialTheme.typography.headlineMedium, color = app.talklive.ui.theme.AccentText, modifier = Modifier.padding(horizontal = 8.dp))
                        androidx.compose.material3.OutlinedTextField(
                            idTag, { v -> idTag = v.filter { it.isDigit() }.take(4) },
                            label = { Text(stringResource(R.string.id_numbers)) },
                            singleLine = true, shape = RoundedCornerShape(16.dp), modifier = Modifier.width(110.dp).focusRequester(tagFocus),
                            keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(keyboardType = androidx.compose.ui.text.input.KeyboardType.NumberPassword, imeAction = ImeAction.Done),
                            keyboardActions = androidx.compose.foundation.text.KeyboardActions(onDone = { if (idOk) vm.saveFriendId(handle) }),
                        )
                    }
                    ErrorBanner(vm.error)
                    Spacer(Modifier.height(16.dp))
                    PrimaryButton(stringResource(R.string.save), onClick = { vm.saveFriendId(handle) }, enabled = idOk, loading = vm.busy, done = vm.justDone)
                }
                ProfileSheet.Delete -> {
                    var secret by rememberSaveable { mutableStateOf("") }
                    SheetTitle(stringResource(R.string.delete_account), stringResource(R.string.delete_account_body))
                    TalkTextField(secret, { secret = it; vm.clearError() }, stringResource(R.string.delete_account_field), password = true, imeAction = ImeAction.Done)
                    ErrorBanner(vm.error)
                    Spacer(Modifier.height(16.dp))
                    androidx.compose.material3.Button(
                        onClick = { vm.deleteAccount(secret) },
                        enabled = secret.isNotBlank() && !vm.busy,
                        colors = androidx.compose.material3.ButtonDefaults.buttonColors(containerColor = Danger, contentColor = Color.White),
                        modifier = Modifier.fillMaxWidth().height(56.dp),
                        shape = CircleShape,
                    ) { Text(stringResource(R.string.delete_account_confirm), style = MaterialTheme.typography.labelLarge) }
                }
                ProfileSheet.Nickname -> {
                    var nick by rememberSaveable { mutableStateOf(account?.nickname.orEmpty()) }
                    SheetTitle(stringResource(R.string.display_name), stringResource(R.string.display_name_body))
                    TalkTextField(nick, { nick = it.take(24) }, stringResource(R.string.display_name), imeAction = ImeAction.Done, onIme = { vm.saveNickname(nick) })
                    ErrorBanner(vm.error)
                    Spacer(Modifier.height(16.dp))
                    PrimaryButton(stringResource(R.string.save), onClick = { vm.saveNickname(nick) }, enabled = nick.isNotBlank(), loading = vm.busy, done = vm.justDone)
                }
                ProfileSheet.Email -> {
                    var email by rememberSaveable { mutableStateOf(account?.email.orEmpty()) }
                    var pass by rememberSaveable { mutableStateOf("") }
                    SheetTitle(stringResource(R.string.recovery_email), stringResource(R.string.recovery_email_body))
                    TalkTextField(email, { email = it }, stringResource(R.string.email), keyboardType = KeyboardType.Email)
                    Spacer(Modifier.height(8.dp))
                    TalkTextField(pass, { pass = it }, stringResource(R.string.current_password), password = true, imeAction = ImeAction.Done)
                    ErrorBanner(vm.error)
                    Spacer(Modifier.height(16.dp))
                    PrimaryButton(
                        stringResource(R.string.save), onClick = { vm.saveEmail(email, pass) },
                        enabled = email.contains('@') && pass.isNotEmpty(), loading = vm.busy,
                    )
                }
                ProfileSheet.Password -> {
                    var current by rememberSaveable { mutableStateOf("") }
                    var new by rememberSaveable { mutableStateOf("") }
                    SheetTitle(stringResource(R.string.change_password))
                    TalkTextField(current, { current = it }, stringResource(R.string.current_password), password = true)
                    Spacer(Modifier.height(8.dp))
                    TalkTextField(
                        new, { new = it }, stringResource(R.string.new_password), password = true,
                        imeAction = ImeAction.Done, supporting = stringResource(R.string.password_hint),
                    )
                    ErrorBanner(vm.error)
                    Spacer(Modifier.height(16.dp))
                    PrimaryButton(
                        stringResource(R.string.save), onClick = { vm.savePassword(current, new) },
                        enabled = current.isNotEmpty() && new.length >= 8, loading = vm.busy,
                    )
                }
            }
        }
    }
}

@Composable
private fun SheetTitle(title: String, body: String? = null) {
    Text(title, style = MaterialTheme.typography.titleLarge, color = MaterialTheme.colorScheme.onBackground)
    body?.let {
        Spacer(Modifier.height(4.dp))
        Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
    Spacer(Modifier.height(16.dp))
}

