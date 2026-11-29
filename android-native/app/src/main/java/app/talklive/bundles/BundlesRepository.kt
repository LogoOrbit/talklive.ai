package app.talklive.bundles

import app.talklive.billing.PlayBilling
import app.talklive.data.IdentityStore
import app.talklive.net.Http
import app.talklive.net.ServerConfig
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import javax.inject.Inject
import javax.inject.Singleton

/** One premium bundle (server/bundles.js), with whether this account owns it. */
data class Bundle(
    val id: String,
    val name: String,
    val theme: String,
    val tagline: String,
    /** US price from the catalog; Play's local price is shown when it has loaded. */
    val price: Double,
    val productId: String,
    val items: List<String>,
    val owned: Boolean,
)

data class BundlesState(
    val bundles: List<Bundle> = emptyList(),
    val equipped: String? = null,
    val loaded: Boolean = false,
    val error: Boolean = false,
)

/**
 * Premium bundles: the catalog and what this account owns, both from the server, which
 * is also what the website reads, so a bundle bought here shows there and on every phone.
 * Purchases go through [PlayBilling]; each confirmed one bumps bundlesChanged and this reloads.
 */
@Singleton
class BundlesRepository @Inject constructor(
    private val identity: IdentityStore,
    private val billing: PlayBilling,
) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val http = Http.withTimeout(20)
    private val _state = MutableStateFlow(BundlesState())
    val state: StateFlow<BundlesState> = _state

    init {
        scope.launch { billing.bundlesChanged.drop(1).collect { load() } }
    }

    suspend fun load() = withContext(Dispatchers.IO) {
        val json = runCatching {
            val url = "${ServerConfig.url}/api/bundles".toHttpUrl().newBuilder()
                .addQueryParameter("clientId", identity.clientId)
                .addQueryParameter("identityToken", identity.identityToken ?: "")
                .build()
            http.newCall(Request.Builder().url(url).header("Accept", "application/json").build()).execute().use { res ->
                if (!res.isSuccessful) error("http ${res.code}")
                JSONObject(res.body?.string().orEmpty())
            }
        }.getOrNull()
        if (json == null) { _state.value = _state.value.copy(error = !_state.value.loaded); return@withContext }
        _state.value = parse(json)
    }

    /** Wear a bundle (or none). Shown at once; the server's answer settles it. */
    suspend fun equip(bundleId: String?) = withContext(Dispatchers.IO) {
        val before = _state.value
        _state.value = before.copy(equipped = bundleId)
        val body = JSONObject().put("clientId", identity.clientId).put("identityToken", identity.identityToken ?: "")
            .put("bundleId", bundleId ?: JSONObject.NULL)
            .toString().toRequestBody("application/json".toMediaType())
        val json = runCatching {
            http.newCall(Request.Builder().url("${ServerConfig.url}/api/bundles/equip").post(body).build()).execute().use { res ->
                JSONObject(res.body?.string().orEmpty())
            }
        }.getOrNull()
        _state.value = if (json != null && json.optBoolean("ok")) parse(json) else before
    }

    private fun parse(o: JSONObject): BundlesState {
        val arr = o.optJSONArray("bundles")
        val list = if (arr == null) emptyList() else (0 until arr.length()).mapNotNull { i ->
            val b = arr.optJSONObject(i) ?: return@mapNotNull null
            val items = b.optJSONArray("items")
            Bundle(
                id = b.optString("id"),
                name = b.optString("name"),
                theme = b.optString("theme"),
                tagline = b.optString("tagline"),
                price = b.optDouble("price", 0.0),
                productId = b.optString("productId"),
                items = if (items == null) emptyList() else (0 until items.length()).map { items.optString(it) },
                owned = b.optBoolean("owned"),
            )
        }.filter { it.id.isNotBlank() }
        val eq = if (o.isNull("equipped")) null else o.optString("equipped").takeIf { it.isNotBlank() }
        return BundlesState(list, eq, loaded = true, error = false)
    }
}
