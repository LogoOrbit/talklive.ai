package app.talklive.ui.bundles

import android.app.Activity
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import app.talklive.billing.PlayBilling
import app.talklive.bundles.BundlesRepository
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.launch
import javax.inject.Inject

@HiltViewModel
class BundlesViewModel @Inject constructor(
    private val repo: BundlesRepository,
    val billing: PlayBilling,
) : ViewModel() {
    val state = repo.state
    val prices = billing.bundlePrices
    val busy = billing.busy
    val message = billing.message

    init { load() }

    fun load() { viewModelScope.launch { repo.load() } }
    fun equip(id: String?) { viewModelScope.launch { repo.equip(id) } }
    fun buy(activity: Activity, productId: String) = billing.buyBundle(activity, productId)
    fun clearMessage() = billing.clearMessage()
}
