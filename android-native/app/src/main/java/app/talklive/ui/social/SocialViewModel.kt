package app.talklive.ui.social

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import app.talklive.social.FoundUser
import app.talklive.social.Person
import app.talklive.social.SocialRepository
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import javax.inject.Inject

/** One row in the Chats list. */
data class Conversation(val person: Person, val unread: Int, val typing: Boolean, val muted: Boolean, val isFriend: Boolean)

@HiltViewModel
class SocialViewModel @Inject constructor(
    private val repo: SocialRepository,
    private val player: app.talklive.voice.VoicePlayer,
) : ViewModel() {
    val voice = repo.voice
    val disappearing = repo.disappearing
    fun setDisappearing(friendClientId: String, on: Boolean) = repo.setDisappearing(friendClientId, on)
    val gates = repo.gates
    val playback = player.state
    fun requestVoice(id: String) = repo.requestVoice(id)
    fun respondVoice(id: String, accept: Boolean) = repo.respondVoice(id, accept)
    fun disableVoice(id: String) = repo.disableVoice(id)
    fun sendVoice(to: String, audio: ByteArray, ms: Long) = repo.sendVoice(to, audio, ms)
    fun play(chatWith: String, voiceId: String) = player.toggle(voiceId) { repo.fetchVoice(voiceId, chatWith) }
    override fun onCleared() { player.stop() }

    val friends = repo.friends
    val requests = repo.requests
    val sent = repo.sent
    val history = repo.history
    val historyHidden = repo.historyHidden
    val unread = repo.unread
    val typing = repo.typing
    val threads = repo.threads
    val muted = repo.muted
    val archived = repo.archived
    fun setArchived(id: String, on: Boolean) = repo.setArchived(id, on)
    val myFriendId = repo.myFriendId
    val incoming = repo.incoming
    val messageEvents = repo.messageEvents
    val outgoing = repo.outgoing
    val toasts: kotlinx.coroutines.flow.SharedFlow<app.talklive.data.UiText> = repo.toasts

    /** Friends, then people met recently, sorted by the latest message. */
    val conversations: StateFlow<List<Conversation>> = combine(
        repo.friends, repo.history, repo.unread, repo.typing, repo.muted,
    ) { friends, history, unread, typing, muted ->
        val friendIds = friends.map { it.clientId }.toSet()
        val all = friends.filter { it.last != null } + history.filter { it.clientId !in friendIds && it.last != null }
        all.sortedByDescending { it.last?.ts ?: 0 }
            .map { Conversation(it, unread[it.clientId] ?: 0, it.clientId in typing, it.clientId in muted, it.clientId in friendIds) }
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())

    val totalUnread: StateFlow<Int> = combine(repo.unread, repo.muted) { u, m -> u.filterKeys { it !in m }.values.sum() }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), 0)

    fun person(id: String): Person? = repo.person(id)
    fun knownFace(id: String): String? = repo.knownFace(id)
    val likes = repo.likes
    val stories = repo.stories
    fun refreshStories() = repo.refreshStories()
    suspend fun postStory(text: String, bg: String, gifs: List<app.talklive.social.StoryGif>) = repo.postStory(text, bg, gifs)
    fun deleteStory(id: String) = repo.deleteStory(id)
    val storyUpload = repo.storyUpload
    fun publishStory(d: app.talklive.social.StoryDraft) = repo.publishStory(d)
    fun retryStory() = repo.retryStory()
    fun dismissStoryUpload() = repo.dismissStoryUpload()
    fun markStorySeen(ownerId: String, id: String) = repo.markStorySeen(ownerId, id)
    fun likeStory(ownerId: String, id: String, on: Boolean) = repo.likeStory(ownerId, id, on)
    fun answerStory(ownerId: String, id: String, emoji: String? = null, text: String? = null) =
        viewModelScope.launch { repo.answerStory(ownerId, id, emoji, text) }
    val liked = repo.liked
    val likeMatches = repo.likeMatches
    fun likePartner(id: String) = repo.likePartner(id)
    fun refreshLikes() = repo.refreshLikes()
    fun sendRequest(id: String, friendId: String? = null) = repo.sendRequest(id, friendId)
    fun removeFromHistory(id: String) = repo.removeFromHistory(id)
    fun sendGif(to: String, g: app.talklive.social.Gif) = repo.sendGif(to, g)
    fun respond(id: String, accept: Boolean) = repo.respond(id, accept)
    fun remove(id: String) = repo.remove(id)
    fun block(id: String) = repo.block(id)
    fun setPinned(id: String, pinned: Boolean) = repo.setPinned(id, pinned)
    fun setMuted(id: String, muted: Boolean) = repo.setMuted(id, muted)
    fun rename(id: String, name: String) = repo.rename(id, name)
    /** Pull to refresh: asks the server for friends and requests again. */
    suspend fun refresh() = repo.refresh()
    suspend fun find(friendId: String): Result<FoundUser> = repo.find(friendId)

    fun openChat(id: String?) {
        repo.openChat = id
        if (id != null) repo.loadThread(id)
    }
    val hasOlder = repo.hasOlder
    fun loadOlder(id: String) = repo.loadOlder(id)
    fun send(to: String, text: String, replyTo: String?) = repo.send(to, text, replyTo)
    fun retry(to: String, id: String) = repo.retry(to, id)
    fun typing(to: String) = repo.typing(to)
    fun edit(to: String, id: String, text: String) = repo.edit(to, id, text)
    fun delete(to: String, id: String) = repo.delete(to, id)
    fun deleteForMe(friend: String, id: String) = repo.deleteForMe(friend, id)
    fun react(to: String, id: String, emoji: String) = repo.react(to, id, emoji)
    fun clearChat(id: String) = repo.clearChat(id)
    fun setOnlineAlert(id: String, on: Boolean) = repo.setOnlineAlert(id, on)
    fun report(id: String, reason: String) = repo.report(id, reason)
    fun cancelRequest(id: String) = repo.cancelRequest(id)
    fun callLater(id: String) = repo.callLater(id)
    val blocked = repo.blocked
    val activity = repo.activity
    fun unblock(id: String) = repo.unblock(id)
    fun clearActivity(id: String) = repo.clearActivity(id)
    fun markActivitySeen() = repo.markActivitySeen()
    suspend fun setHandle(h: String) = repo.setHandle(h)

    fun call(p: Person) = repo.call(p)
    fun cancelCall() = repo.cancelCall()
    fun answer(accept: Boolean) = repo.answer(accept)
}
