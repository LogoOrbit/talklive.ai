package app.talklive.chat

import android.content.Context
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Translate
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import app.talklive.R
import app.talklive.data.IdentityStore
import app.talklive.net.Http
import app.talklive.net.ServerConfig
import app.talklive.social.ChatMessage
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.util.Locale

/**
 * Chat translation into the phone's language (POST /api/translate, the same
 * endpoint the website uses). One tapped message, or every incoming message
 * when auto-translate is on. Results are cached for the app's lifetime.
 */
object Translator {
    private val http by lazy { Http.withTimeout(20) }
    private const val ATTEMPTS = 3
    private val cache = java.util.concurrent.ConcurrentHashMap<String, String>()
    private val _auto = MutableStateFlow<Boolean?>(null)
    private const val PREFS = "chat_translate"
    private const val KEY_AUTO = "auto"

    /** The language messages are translated into: the phone's own. */
    val language: String get() = Locale.getDefault().language.ifBlank { "en" }
    val languageName: String get() = Locale.getDefault().let { it.getDisplayLanguage(it) }.replaceFirstChar { it.titlecase(Locale.getDefault()) }

    fun auto(context: Context): StateFlow<Boolean?> {
        if (_auto.value == null) _auto.value = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean(KEY_AUTO, false)
        return _auto
    }

    fun setAuto(context: Context, on: Boolean) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean(KEY_AUTO, on).apply()
        _auto.value = on
    }

    /** Translations in the same order, or null when it failed. */
    suspend fun translate(context: Context, texts: List<String>): List<String>? = withContext(Dispatchers.IO) {
        val to = language
        val out = texts.map { cache["$to:$it"] }.toMutableList()
        val missing = out.indices.filter { out[it] == null }
        if (missing.isEmpty()) return@withContext out.map { it!! }
        val identity = IdentityStore(context.applicationContext, "identity")
        val body = JSONObject()
            .put("clientId", identity.clientId)
            .put("identityToken", identity.identityToken ?: "")
            .put("to", to)
            .put("texts", JSONArray(missing.map { texts[it].take(1000) }))
        // Retried with backoff on network errors, 429 and 5xx: mobile
        // connections drop, and the server answers 503 while Google is busy.
        repeat(ATTEMPTS) { attempt ->
            var waitMs = 1500L shl attempt
            val arr = try {
                http.newCall(
                    Request.Builder().url("${ServerConfig.url}/api/translate")
                        .post(body.toString().toRequestBody("application/json".toMediaType())).build(),
                ).execute().use { res ->
                    val j = runCatching { JSONObject(res.body?.string().orEmpty()) }.getOrNull()
                    val a = j?.takeIf { res.isSuccessful && it.optBoolean("ok") }?.optJSONArray("translations")
                    if (a != null && a.length() == missing.size) a
                    else if (res.code == 429 || res.code >= 500) {
                        res.header("Retry-After")?.toLongOrNull()?.let { waitMs = it.coerceIn(1, 20) * 1000 }
                        null
                    } else return@withContext null
                }
            } catch (_: java.io.IOException) { null }
            if (arr != null) {
                missing.forEachIndexed { k, i ->
                    val t = if (arr.isNull(k)) texts[i] else arr.optString(k, texts[i])
                    out[i] = t
                    cache["$to:${texts[i]}"] = t
                }
                return@withContext out.map { it ?: "" }
            }
            if (attempt < ATTEMPTS - 1) delay(waitMs)
        }
        null
    }
}

/** Per-chat translation state: which messages are translated, and to what. */
@Stable
class ChatTranslations(private val context: Context, private val scope: CoroutineScope) {
    /** message id -> translated text (absent while not translated). */
    val translated = mutableStateMapOf<String, String>()
    /** message id -> true while showing the translation (false = original). */
    val showing = mutableStateMapOf<String, Boolean>()
    val loading = mutableStateMapOf<String, Boolean>()
    /** Messages already in the reader's language: no link for them. */
    val same = mutableStateMapOf<String, Boolean>()
    val failed = mutableStateMapOf<String, Boolean>()

    fun canTranslate(m: ChatMessage) = !m.mine && m.gifUrl == null && m.voiceMs == null && m.text.isNotBlank() &&
        m.story?.kind != "react" && m.text.any { it.isLetter() } && same[m.id] != true

    fun textFor(m: ChatMessage): String = if (showing[m.id] == true) translated[m.id] ?: m.text else m.text

    /** Tap: translate, or flip between the translation and the original. */
    fun toggle(m: ChatMessage) {
        if (translated.containsKey(m.id)) { showing[m.id] = showing[m.id] != true; return }
        run(listOf(m))
    }

    fun run(list: List<ChatMessage>) {
        val todo = list.filter { canTranslate(it) && !translated.containsKey(it.id) && loading[it.id] != true }
        if (todo.isEmpty()) return
        todo.forEach { loading[it.id] = true; failed.remove(it.id) }
        scope.launch {
            for (chunk in todo.chunked(20)) {
                val res = Translator.translate(context, chunk.map { it.text })
                chunk.forEachIndexed { i, m ->
                    loading.remove(m.id)
                    val t = res?.getOrNull(i)
                    when {
                        t == null -> failed[m.id] = true
                        t.trim() == m.text.trim() -> same[m.id] = true
                        else -> { translated[m.id] = t; showing[m.id] = true }
                    }
                }
            }
        }
    }

    fun showOriginalAll() { showing.keys.toList().forEach { showing[it] = false } }
    fun showTranslatedAll() { translated.keys.toList().forEach { showing[it] = true } }
}

val LocalChatTranslations = compositionLocalOf<ChatTranslations?> { null }

/**
 * Remembers this chat's translations and, while auto-translate is on,
 * translates every incoming message as it arrives.
 */
@Composable
fun rememberChatTranslations(messages: List<ChatMessage>): ChatTranslations {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val tr = remember { ChatTranslations(context.applicationContext, scope) }
    val auto by Translator.auto(context).collectAsState()
    LaunchedEffect(auto, messages.size) {
        if (auto == true) { tr.run(messages.takeLast(40)); tr.showTranslatedAll() }
    }
    return tr
}

/** "Translate to X" / "Translated · Show original" under an incoming message. */
@Composable
fun TranslateLink(m: ChatMessage, color: Color, modifier: Modifier = Modifier) {
    val tr = LocalChatTranslations.current ?: return
    if (!tr.canTranslate(m)) return
    val label = when {
        tr.loading[m.id] == true -> stringResource(R.string.translating)
        tr.failed[m.id] == true -> stringResource(R.string.translate_failed)
        tr.showing[m.id] == true -> stringResource(R.string.translated_show_original)
        else -> stringResource(R.string.translate_to, Translator.languageName)
    }
    Text(
        label, color = color.copy(alpha = 0.7f), style = MaterialTheme.typography.labelSmall,
        modifier = modifier.padding(top = 3.dp).clickable { tr.toggle(m) },
    )
}

/** The auto-translate switch shown at the top of a chat. */
@Composable
fun AutoTranslateRow(modifier: Modifier = Modifier) {
    val context = LocalContext.current
    val tr = LocalChatTranslations.current
    val auto by Translator.auto(context).collectAsState()
    Row(
        modifier.clickable { val on = auto != true; Translator.setAuto(context, on); if (!on) tr?.showOriginalAll() }.padding(horizontal = 16.dp, vertical = 2.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(Icons.Rounded.Translate, null, tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.size(18.dp))
        Spacer(Modifier.width(8.dp))
        Text(
            stringResource(R.string.auto_translate_to, Translator.languageName),
            style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.weight(1f),
        )
        Switch(checked = auto == true, onCheckedChange = { Translator.setAuto(context, it); if (!it) tr?.showOriginalAll() }, modifier = Modifier.padding(start = 8.dp))
    }
}
