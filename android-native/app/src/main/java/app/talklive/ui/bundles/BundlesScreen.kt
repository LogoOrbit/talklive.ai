package app.talklive.ui.bundles

import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Tab
import androidx.compose.material3.TabRow
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.talklive.R
import app.talklive.billing.PlayMessage
import app.talklive.bundles.Bundle
import app.talklive.call.CallPhase

private fun Context.activity(): Activity? = when (this) { is Activity -> this; is ContextWrapper -> baseContext.activity(); else -> null }

/** "Play my bundle's music while I look for someone" (off by default). */
object BundlePrefs {
    fun music(context: Context) = context.getSharedPreferences("bundles", Context.MODE_PRIVATE).getBoolean("music", false)
    fun setMusic(context: Context, on: Boolean) = context.getSharedPreferences("bundles", Context.MODE_PRIVATE).edit().putBoolean("music", on).apply()
}

/** Profile > Bundles: the shop and "My collection". */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun BundlesScreen(onBack: () -> Unit, startOnCollection: Boolean = false, vm: BundlesViewModel = hiltViewModel()) {
    BackHandler(onBack = onBack)
    val context = LocalContext.current
    val state by vm.state.collectAsStateWithLifecycle()
    val prices by vm.prices.collectAsStateWithLifecycle()
    val message by vm.message.collectAsStateWithLifecycle()
    var tab by remember { mutableStateOf(if (startOnCollection) 1 else 0) }
    var open by remember { mutableStateOf<Bundle?>(null) }
    var preview by remember { mutableStateOf<String?>(null) }
    var musicFor by remember { mutableStateOf<String?>(null) }
    DisposableEffect(Unit) { onDispose { BundleSound.music(null) } }
    LaunchedEffect(message) {
        val m = message ?: return@LaunchedEffect
        val text = when (m) {
            PlayMessage.BundleUnlocked -> context.getString(R.string.bundle_unlocked)
            PlayMessage.Pending -> context.getString(R.string.plus_pending)
            PlayMessage.Later -> context.getString(R.string.plus_later)
            PlayMessage.ItemUnavailable -> context.getString(R.string.bundle_unavailable)
            PlayMessage.BillingUnavailable -> context.getString(R.string.plus_billing_unavailable)
            is PlayMessage.Error -> context.getString(R.string.plus_failed)
            else -> null
        }
        if (text != null) Toast.makeText(context, text, Toast.LENGTH_LONG).show()
        vm.clearMessage()
    }
    fun priceOf(b: Bundle) = prices[b.productId] ?: "$" + String.format(java.util.Locale.US, "%.2f", b.price)
    fun buy(b: Bundle) { context.activity()?.let { vm.buy(it, b.productId) } }

    Box(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background)) {
        Column(Modifier.fillMaxSize()) {
            Row(Modifier.fillMaxWidth().statusBarsPadding().padding(horizontal = 4.dp, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Rounded.ArrowBack, stringResource(R.string.back)) }
                Text(stringResource(R.string.bundles_title), style = MaterialTheme.typography.titleLarge, color = MaterialTheme.colorScheme.onBackground)
            }
            TabRow(selectedTabIndex = tab, containerColor = MaterialTheme.colorScheme.background) {
                Tab(tab == 0, { tab = 0 }, text = { Text(stringResource(R.string.bundles_shop)) })
                Tab(tab == 1, { tab = 1 }, text = { Text(stringResource(R.string.bundles_collection)) })
            }
            if (tab == 0) {
                LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
                    item {
                        Text(stringResource(R.string.bundles_intro), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    items(state.bundles, key = { it.id }) { b ->
                        BundleCard(b, priceOf(b), equipped = state.equipped == b.id,
                            onOpen = { open = b }, onPreview = { preview = b.id },
                            onBuy = { buy(b) }, onEquip = { vm.equip(if (state.equipped == b.id) null else b.id) })
                    }
                    if (!state.loaded) item { Text(stringResource(if (state.error) R.string.bundles_error else R.string.loading), color = MaterialTheme.colorScheme.onSurfaceVariant) }
                }
            } else {
                CollectionList(state.bundles.filter { it.owned }, state.equipped, onPreview = { preview = it }, onEquip = { vm.equip(it) }, onShop = { tab = 0 })
            }
        }
        open?.let { b ->
            ModalBottomSheet(onDismissRequest = { open = null; if (musicFor != null) { BundleSound.music(null); musicFor = null } }, containerColor = MaterialTheme.colorScheme.surface) {
                Column(Modifier.fillMaxWidth().padding(horizontal = 20.dp).navigationBarsPadding().padding(bottom = 16.dp)) {
                    Box(Modifier.fillMaxWidth().height(200.dp).clip(RoundedCornerShape(20.dp)).background(art(b.id)), contentAlignment = Alignment.Center) { BundleAvatar(b.id, 150.dp) }
                    Spacer(Modifier.height(14.dp))
                    Text(b.name, style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.ExtraBold)
                    Text(b.tagline, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Spacer(Modifier.height(10.dp))
                    (b.items + stringResource(R.string.bundle_forever)).forEach { item ->
                        Row(Modifier.padding(vertical = 5.dp), verticalAlignment = Alignment.CenterVertically) {
                            Box(Modifier.size(9.dp).clip(RoundedCornerShape(3.dp)).background(BUNDLE_LOOKS[b.id]?.primary ?: Color.Gray))
                            Spacer(Modifier.width(10.dp))
                            Text(item, style = MaterialTheme.typography.bodyLarge)
                        }
                    }
                    Spacer(Modifier.height(14.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        FilledTonalButton(onClick = { preview = b.id }) { Text(stringResource(R.string.bundle_preview)) }
                        FilledTonalButton(onClick = {
                            if (musicFor == b.id) { BundleSound.music(null); musicFor = null } else { BundleSound.music(b.id); musicFor = b.id }
                        }) { Text(stringResource(if (musicFor == b.id) R.string.bundle_music_stop else R.string.bundle_music_play)) }
                    }
                    Spacer(Modifier.height(10.dp))
                    when {
                        !b.owned -> Button(onClick = { buy(b) }, modifier = Modifier.fillMaxWidth()) { Text(stringResource(R.string.bundle_buy, priceOf(b))) }
                        state.equipped == b.id -> FilledTonalButton(onClick = { vm.equip(null) }, modifier = Modifier.fillMaxWidth()) { Text(stringResource(R.string.bundle_unequip)) }
                        else -> Button(onClick = { vm.equip(b.id) }, modifier = Modifier.fillMaxWidth()) { Text(stringResource(R.string.bundle_equip)) }
                    }
                    Text(
                        stringResource(if (b.owned) R.string.bundle_owned_note else R.string.bundle_buy_note),
                        style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(top = 8.dp),
                    )
                }
            }
        }
        preview?.let { id -> ConnectionOverlay(id, stringResource(R.string.bundle_preview), onDone = { preview = null }) }
    }
}

private fun art(id: String): Brush {
    val l = BUNDLE_LOOKS[id] ?: return Brush.linearGradient(listOf(Color.DarkGray, Color.Black))
    return Brush.radialGradient(listOf(l.primary.copy(alpha = 0.7f), l.dark, Color(0xFF05070F)))
}

@Composable
private fun BundleCard(b: Bundle, price: String, equipped: Boolean, onOpen: () -> Unit, onPreview: () -> Unit, onBuy: () -> Unit, onEquip: () -> Unit) {
    Surface(shape = RoundedCornerShape(20.dp), color = Color(0xFF0D1222), modifier = Modifier.fillMaxWidth().clickable(onClick = onOpen)) {
        Column {
            Box(Modifier.fillMaxWidth().height(170.dp).background(art(b.id)), contentAlignment = Alignment.Center) {
                BundleAvatar(b.id, 124.dp)
                Text(b.theme.uppercase(), color = Color.White, fontSize = 11.sp, fontWeight = FontWeight.Bold,
                    modifier = Modifier.align(Alignment.TopStart).padding(12.dp).clip(CircleShape).background(Color.Black.copy(alpha = 0.45f)).padding(horizontal = 10.dp, vertical = 4.dp))
                if (b.owned) Text(stringResource(R.string.bundle_owned), color = Color.White, fontSize = 11.sp, fontWeight = FontWeight.Bold,
                    modifier = Modifier.align(Alignment.TopEnd).padding(12.dp).clip(CircleShape).background(Color(0xFF16A34A)).padding(horizontal = 10.dp, vertical = 4.dp))
            }
            Column(Modifier.padding(14.dp)) {
                Text(b.name, color = Color.White, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                Text(b.tagline, color = Color(0xFFA3ABC2), style = MaterialTheme.typography.bodyMedium)
                Spacer(Modifier.height(10.dp))
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(if (b.owned) stringResource(R.string.bundle_owned) else price, color = Color.White, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.ExtraBold, modifier = Modifier.weight(1f))
                    FilledTonalButton(onClick = onPreview) { Text(stringResource(R.string.bundle_preview)) }
                    Spacer(Modifier.width(8.dp))
                    if (!b.owned) Button(onClick = onBuy) { Text(stringResource(R.string.bundle_get)) }
                    else Button(onClick = onEquip, colors = if (equipped) ButtonDefaults.filledTonalButtonColors() else ButtonDefaults.buttonColors()) {
                        Text(stringResource(if (equipped) R.string.bundle_equipped else R.string.bundle_equip))
                    }
                }
            }
        }
    }
}

@Composable
private fun CollectionList(owned: List<Bundle>, equipped: String?, onPreview: (String) -> Unit, onEquip: (String?) -> Unit, onShop: () -> Unit) {
    val context = LocalContext.current
    var music by remember { mutableStateOf(BundlePrefs.music(context)) }
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        if (owned.isEmpty()) item {
            Column(Modifier.fillMaxWidth().padding(top = 24.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                Text(stringResource(R.string.bundles_empty), textAlign = TextAlign.Center, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Spacer(Modifier.height(12.dp))
                Button(onClick = onShop) { Text(stringResource(R.string.bundles_browse)) }
            }
        }
        items(owned, key = { it.id }) { b ->
            Row(Modifier.fillMaxWidth().padding(vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                BundleAvatar(b.id, 52.dp)
                Spacer(Modifier.width(12.dp))
                Column(Modifier.weight(1f)) {
                    Text(b.name, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                    Text(b.theme + if (equipped == b.id) " · " + stringResource(R.string.bundle_equipped) else "", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                FilledTonalButton(onClick = { onPreview(b.id) }) { Text(stringResource(R.string.bundle_preview)) }
                Spacer(Modifier.width(6.dp))
                if (equipped == b.id) FilledTonalButton(onClick = { onEquip(null) }) { Text(stringResource(R.string.bundle_unequip)) }
                else Button(onClick = { onEquip(b.id) }) { Text(stringResource(R.string.bundle_equip)) }
            }
        }
        if (owned.isNotEmpty()) item {
            Row(Modifier.fillMaxWidth().padding(top = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(stringResource(R.string.bundle_music_setting), style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f))
                Switch(checked = music, onCheckedChange = { music = it; BundlePrefs.setMusic(context, it) })
            }
        }
    }
}

/** Full-screen connection effect for one bundle (~3 s); tap to skip. */
@Composable
fun ConnectionOverlay(id: String, subtitle: String?, durationMs: Int = 3200, sound: Boolean = true, onDone: () -> Unit) {
    val look = BUNDLE_LOOKS[id] ?: run { LaunchedEffect(id) { onDone() }; return }
    val progress = remember(id) { Animatable(0f) }
    LaunchedEffect(id) {
        if (sound) BundleSound.connect(id)
        progress.animateTo(1f, tween(durationMs, easing = LinearEasing))
        onDone()
    }
    val k = progress.value
    val appear = (k / 0.15f).coerceIn(0f, 1f) * (if (k > 0.85f) ((1 - k) / 0.15f).coerceIn(0f, 1f) else 1f)
    Box(Modifier.fillMaxSize().clickable(interactionSource = remember { androidx.compose.foundation.interaction.MutableInteractionSource() }, indication = null) { onDone() }, contentAlignment = Alignment.Center) {
        BundleEffectCanvas(id, k, Modifier.fillMaxSize())
        Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.graphicsLayer { alpha = appear; val sc = 0.6f + 0.4f * appear; scaleX = sc; scaleY = sc }) {
            Box(Modifier.size(170.dp).clip(CircleShape).background(look.secondary.copy(alpha = 0.5f)).padding(5.dp)) { BundleAvatar(id, 160.dp) }
            Spacer(Modifier.height(14.dp))
            Text(look.name, color = Color.White, fontSize = 24.sp, fontWeight = FontWeight.ExtraBold)
            subtitle?.let { Text(it, color = Color.White.copy(alpha = 0.85f), style = MaterialTheme.typography.bodyMedium) }
        }
    }
}

/**
 * Plays bundle effects when a call or chat connects: the partner's bundle, then your own.
 * Also plays your bundle's music while searching, if you switched that on.
 */
@Composable
fun BundleConnectionHost(phase: CallPhase, vm: BundlesViewModel = hiltViewModel()) {
    val context = LocalContext.current
    val state by vm.state.collectAsStateWithLifecycle()
    var queue by remember { mutableStateOf<List<Pair<String, String?>>>(emptyList()) }
    val partner = (phase as? CallPhase.Connected)?.partner
    val partnerKey = partner?.clientId
    LaunchedEffect(partnerKey) {
        val p = partner ?: return@LaunchedEffect
        val mine = state.equipped
        val q = mutableListOf<Pair<String, String?>>()
        p.bundle?.takeIf { it in BUNDLE_LOOKS }?.let { q += it to context.getString(R.string.bundle_partner_connected, p.username) }
        mine?.takeIf { it in BUNDLE_LOOKS && it != p.bundle }?.let { q += it to context.getString(R.string.bundle_yours) }
        queue = q
    }
    val searching = phase is CallPhase.Searching
    LaunchedEffect(searching, state.equipped) {
        if (searching && state.equipped != null && BundlePrefs.music(context)) BundleSound.music(state.equipped) else BundleSound.music(null)
    }
    queue.firstOrNull()?.let { (id, sub) ->
        androidx.compose.runtime.key(id + sub) { ConnectionOverlay(id, sub, durationMs = if (queue.size > 1) 3200 else 3000, onDone = { queue = queue.drop(1) }) }
    }
}
