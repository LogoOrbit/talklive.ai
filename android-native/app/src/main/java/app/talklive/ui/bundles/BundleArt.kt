package app.talklive.ui.bundles

import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.unit.Dp
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.sin

/** Look of each bundle, matching public/bundles.js and server/bundles.js. */
data class BundleLook(val name: String, val primary: Color, val secondary: Color, val dark: Color)

val BUNDLE_LOOKS = mapOf(
    "christmas" to BundleLook("Winter Wonder", Color(0xFFC81E3A), Color(0xFF1F8A4C), Color(0xFF0F2A1D)),
    "cyberpunk" to BundleLook("Neon Runner", Color(0xFFFF2BD6), Color(0xFF00F0FF), Color(0xFF0A0A1F)),
    "dark_fantasy" to BundleLook("Ashen Crown", Color(0xFFD97706), Color(0xFF7C1D1D), Color(0xFF120A14)),
    "samurai" to BundleLook("Way of the Blade", Color(0xFFE11D48), Color(0xFFFBCFE8), Color(0xFF111827)),
    "galactic" to BundleLook("Event Horizon", Color(0xFF7C3AED), Color(0xFF38BDF8), Color(0xFF05051A)),
)

/** A bundle's animated avatar: a small looping scene drawn in a circle. */
@Composable
fun BundleAvatar(id: String, size: Dp, modifier: Modifier = Modifier) {
    val look = BUNDLE_LOOKS[id] ?: return
    val t by rememberInfiniteTransition(label = "bundle").animateFloat(0f, 1f, infiniteRepeatable(tween(4000, easing = LinearEasing)), label = "t")
    Canvas(modifier.size(size).clip(CircleShape)) {
        val s = this.size.minDimension / 100f
        drawRect(Brush.radialGradient(listOf(look.dark.copy(alpha = 1f).lighten(0.25f), look.dark), center = Offset(50 * s, 40 * s), radius = 80 * s))
        when (id) {
            "christmas" -> christmas(s, t)
            "cyberpunk" -> cyberpunk(s, t)
            "dark_fantasy" -> darkFantasy(s, t)
            "samurai" -> samurai(s, t)
            else -> galactic(s, t)
        }
    }
}

private fun Color.lighten(k: Float) = Color(red + (1 - red) * k * 0.3f, green + (1 - green) * k * 0.3f, blue + (1 - blue) * k * 0.3f, alpha)

private fun DrawScope.christmas(s: Float, t: Float) {
    for (i in 0 until 9) {
        val x = (8 + (i * 11) % 86) * s
        val y = (((t * (1.2f + (i % 4) * 0.2f) + i * 0.13f) % 1f) * 108 - 4) * s
        drawCircle(Color.White.copy(alpha = 0.9f), (1 + (i % 3) * 0.5f) * s, Offset(x, y))
    }
    val bob = sin(t * 2 * PI.toFloat() * 2) * 1.5f * s
    val brown = Color(0xFF8A5A2B)
    listOf(Offset(30f, 30f) to Offset(18f, 6f), Offset(70f, 30f) to Offset(82f, 6f)).forEach { (a, b) ->
        drawLine(brown, Offset(a.x * s, a.y * s + bob), Offset(b.x * s, b.y * s + bob), 4 * s, StrokeCap.Round)
    }
    drawOval(Color(0xFFA86B36), Offset(24 * s, 28 * s + bob), Size(52 * s, 56 * s))
    drawOval(Color(0xFFE9C79C), Offset(35 * s, 59 * s + bob), Size(30 * s, 22 * s))
    drawCircle(Color(0xFF1A1A1A), 4 * s, Offset(40 * s, 50 * s + bob)); drawCircle(Color(0xFF1A1A1A), 4 * s, Offset(60 * s, 50 * s + bob))
    val pulse = 0.55f + 0.45f * ((sin(t * 2 * PI.toFloat() * 3) + 1) / 2)
    drawCircle(Color(0xFFFF4D5E).copy(alpha = 0.25f), (8 + 5 * pulse) * s, Offset(50 * s, 64 * s + bob))
    drawCircle(Color(0xFFE11D2E).copy(alpha = pulse), 6 * s, Offset(50 * s, 64 * s + bob))
    val hat = Path().apply { moveTo(26 * s, 32 * s + bob); quadraticTo(50 * s, 2 * s + bob, 74 * s, 32 * s + bob); close() }
    drawPath(hat, Color(0xFFC81E3A))
    drawRoundRect(Color(0xFFF4F1E8), Offset(24 * s, 30 * s + bob), Size(52 * s, 7 * s), androidx.compose.ui.geometry.CornerRadius(3.5f * s))
    drawCircle(Color(0xFFF4F1E8), 5 * s, Offset(72 * s, 12 * s + bob))
}

private fun DrawScope.cyberpunk(s: Float, t: Float) {
    val glitch = if ((t * 25).toInt() % 25 == 0) 1.5f * s else 0f
    val helmet = Path().apply {
        moveTo(22 * s + glitch, 56 * s); cubicTo(22 * s + glitch, 26 * s, 78 * s + glitch, 26 * s, 78 * s + glitch, 56 * s)
        lineTo(74 * s + glitch, 78 * s); quadraticTo(50 * s + glitch, 90 * s, 26 * s + glitch, 78 * s); close()
    }
    drawPath(helmet, Color(0xFFC9D3E6))
    drawRoundRect(Brush.horizontalGradient(listOf(Color(0xFFFF2BD6), Color(0xFF00F0FF)), 24 * s, 76 * s), Offset(24 * s + glitch, 44 * s), Size(52 * s, 14 * s), androidx.compose.ui.geometry.CornerRadius(7 * s))
    val sx = (24 + ((t * 2.5f) % 1f) * 52) * s
    drawRect(Color.White.copy(alpha = 0.7f), Offset(sx, 44 * s), Size(5 * s, 14 * s))
    val c = if ((t * 2) % 1f < 0.5f) Color(0xFF00F0FF) else Color(0xFFFF2BD6)
    drawPath(helmet, c, style = Stroke(1.5f * s))
    drawLine(Color(0xFF5B6478), Offset(34 * s, 70 * s), Offset(66 * s, 70 * s), 2 * s)
}

private fun DrawScope.darkFantasy(s: Float, t: Float) {
    for (i in 0 until 8) {
        val k = (t * (1.4f + (i % 3) * 0.3f) + i * 0.17f) % 1f
        drawCircle(Color(0xFFF59E0B).copy(alpha = 1 - k), 1.4f * s, Offset((14 + (i * 13) % 74) * s, (104 - 84 * k) * s))
    }
    val crown = Path().apply {
        moveTo(24 * s, 34 * s); lineTo(30 * s, 16 * s); lineTo(38 * s, 28 * s); lineTo(44 * s, 12 * s); lineTo(50 * s, 26 * s)
        lineTo(56 * s, 12 * s); lineTo(62 * s, 28 * s); lineTo(70 * s, 16 * s); lineTo(76 * s, 34 * s); close()
    }
    drawPath(crown, Color(0xFFC9A227))
    drawCircle(Color(0xFFDC2626), 3 * s, Offset(50 * s, 22 * s))
    drawOval(Color(0xFFD8D2C4), Offset(26 * s, 30 * s), Size(48 * s, 50 * s))
    drawOval(Color(0xFF120A14), Offset(32 * s, 45 * s), Size(13 * s, 10 * s)); drawOval(Color(0xFF120A14), Offset(55 * s, 45 * s), Size(13 * s, 10 * s))
    val flick = 0.4f + 0.6f * ((sin(t * 2 * PI.toFloat() * 5) + 1) / 2)
    drawCircle(Color(0xFFFF7A1A).copy(alpha = flick), 2.6f * s, Offset(39 * s, 51 * s)); drawCircle(Color(0xFFFF7A1A).copy(alpha = 1.4f - flick), 2.6f * s, Offset(61 * s, 51 * s))
    for (x in listOf(40, 45, 50, 55, 60)) drawLine(Color(0xFF120A14), Offset(x * s, 72 * s), Offset(x * s, 78 * s), 1.6f * s)
}

private fun DrawScope.samurai(s: Float, t: Float) {
    drawCircle(Color(0xFFF8E7C9).copy(alpha = 0.85f), 8 * s, Offset(86 * s, 14 * s))
    for (i in 0 until 7) {
        val k = (t * (1f + (i % 3) * 0.25f) + i * 0.15f) % 1f
        val x = (6 + (i * 15) % 88 + 10 * sin(k * PI.toFloat() * 2)) * s
        drawOval(Color(0xFFFBCFE8), Offset(x, (k * 108 - 4) * s), Size(5 * s, 3 * s))
    }
    val sway = sin(t * 2 * PI.toFloat()) * 2f
    rotate(sway, Offset(50 * s, 60 * s)) {
        drawPath(Path().apply { moveTo(30 * s, 36 * s); lineTo(22 * s, 16 * s); lineTo(38 * s, 30 * s); close() }, Color(0xFFF3E9D2))
        drawPath(Path().apply { moveTo(70 * s, 36 * s); lineTo(78 * s, 16 * s); lineTo(62 * s, 30 * s); close() }, Color(0xFFF3E9D2))
        drawPath(Path().apply { moveTo(26 * s, 44 * s); cubicTo(26 * s, 26 * s, 74 * s, 26 * s, 74 * s, 44 * s); lineTo(72 * s, 66 * s); quadraticTo(50 * s, 86 * s, 28 * s, 66 * s); close() }, Color(0xFFC81E3A))
        drawPath(Path().apply { moveTo(32 * s, 46 * s); lineTo(46 * s, 50 * s); lineTo(32 * s, 54 * s); close() }, Color(0xFF111111))
        drawPath(Path().apply { moveTo(68 * s, 46 * s); lineTo(54 * s, 50 * s); lineTo(68 * s, 54 * s); close() }, Color(0xFF111111))
        drawOval(Color(0xFF111111), Offset(36 * s, 61 * s), Size(28 * s, 10 * s))
    }
    if (t > 0.86f && t < 0.9f) drawLine(Color.White.copy(alpha = 0.95f), Offset(88 * s, 92 * s), Offset(16 * s, 8 * s), 1.2f * s)
}

private fun DrawScope.galactic(s: Float, t: Float) {
    for (i in 0 until 14) {
        val a = 0.2f + 0.8f * ((sin((t + i * 0.13f) * 2 * PI.toFloat() * 2) + 1) / 2)
        drawCircle(Color.White.copy(alpha = a), 0.9f * s, Offset(((i * 37) % 100) * s, ((i * 53) % 100) * s))
    }
    val bob = sin(t * 2 * PI.toFloat()) * 3 * s
    drawCircle(Color(0xFFE5E7F0), 28 * s, Offset(50 * s, 52 * s + bob))
    drawOval(Brush.linearGradient(listOf(Color(0xFF38BDF8), Color(0xFF7C3AED), Color(0xFFF472B6)), Offset(30 * s, 35 * s), Offset(70 * s, 69 * s)), Offset(30 * s, 35 * s + bob), Size(40 * s, 34 * s))
    rotate(t * 360f, Offset(50 * s, 52 * s)) {
        drawOval(Color(0xFF38BDF8).copy(alpha = 0.55f), Offset(6 * s, 42 * s), Size(88 * s, 20 * s), style = Stroke(1 * s))
        drawCircle(Color(0xFFFACC15), 2.4f * s, Offset(94 * s, 52 * s))
    }
}

// -----------------------------------------------------------------------------
// The connection effect: particles over the whole screen for about 3 seconds.
// -----------------------------------------------------------------------------

private class P(var x: Float, var y: Float, var vx: Float, var vy: Float, val r: Float, val c: Color, var a: Float = 0f)

@Composable
fun BundleEffectCanvas(id: String, progress: Float, modifier: Modifier = Modifier) {
    val look = BUNDLE_LOOKS[id] ?: return
    val particles = androidx.compose.runtime.remember(id) { mutableListOf<P>() }
    Canvas(modifier) {
        val w = size.width; val h = size.height
        if (particles.isEmpty()) seed(id, particles, w, h)
        val fade = when { progress < 0.12f -> progress / 0.12f; progress > 0.85f -> (1 - progress) / 0.15f; else -> 1f }.coerceIn(0f, 1f)
        drawRect(look.dark.copy(alpha = 0.9f * fade))
        drawRect(Brush.radialGradient(listOf(look.primary.copy(alpha = 0.45f * fade), Color.Transparent), Offset(w / 2, h / 2), maxOf(w, h) * 0.55f))
        when (id) {
            "cyberpunk" -> {
                val rnd = java.util.Random((progress * 40).toInt().toLong())
                repeat(10) { drawRect((if (rnd.nextBoolean()) Color(0xFFFF2BD6) else Color(0xFF00F0FF)).copy(alpha = 0.45f * fade), Offset(0f, rnd.nextFloat() * h), Size(w, 2f + rnd.nextFloat() * 18f)) }
                drawRect(Color(0xFF00F0FF).copy(alpha = 0.35f * fade), Offset(0f, (progress * 2.4f % 1f) * h), Size(w, 4f))
            }
            "galactic" -> particles.forEach { p ->
                p.a += p.vx * (0.6f + progress * 2.2f)
                if (p.a > maxOf(w, h)) p.a = 0f
                val x1 = w / 2 + cos(p.x) * p.a; val y1 = h / 2 + sin(p.x) * p.a
                val x0 = w / 2 + cos(p.x) * (p.a - p.vx * 4); val y0 = h / 2 + sin(p.x) * (p.a - p.vx * 4)
                drawLine(p.c.copy(alpha = fade), Offset(x0, y0), Offset(x1, y1), 2f)
            }
            else -> {
                particles.forEach { p ->
                    p.x += p.vx; p.y += p.vy
                    if (id == "dark_fantasy" && p.y < -5) { p.y = h + 5 }
                    if (id != "dark_fantasy" && p.y > h) { p.y = -5f }
                    if (id == "samurai") drawOval(p.c.copy(alpha = fade), Offset(p.x, p.y), Size(p.r * 2, p.r * 1.1f))
                    else drawCircle(p.c.copy(alpha = fade), p.r, Offset(p.x, p.y))
                }
                if (id == "samurai" && progress in 0.08f..0.3f) {
                    val k = ((progress - 0.08f) / 0.22f).coerceIn(0f, 1f)
                    drawLine(Color.White.copy(alpha = 1 - k), Offset(w * 0.05f, h * 0.85f), Offset(w * (0.05f + 0.9f * minOf(1f, k * 2)), h * (0.85f - 0.7f * minOf(1f, k * 2))), 6f + 14f * (1 - k))
                }
                if (id == "dark_fantasy") {
                    val r = minOf(w, h) * 0.32f
                    rotate(progress * 115f, Offset(w / 2, h / 2)) {
                        drawArc(look.primary.copy(alpha = 0.6f * fade), 0f, 360f * minOf(1f, progress * 3), false, Offset(w / 2 - r, h / 2 - r), Size(2 * r, 2 * r), style = Stroke(3f))
                        for (i in 0 until 6) {
                            val an = i / 6f * 2 * PI.toFloat()
                            drawLine(look.primary.copy(alpha = 0.6f * fade), Offset(w / 2 + cos(an) * r, h / 2 + sin(an) * r), Offset(w / 2 + cos(an + 2.1f) * r, h / 2 + sin(an + 2.1f) * r), 3f)
                        }
                    }
                }
            }
        }
    }
}

private fun seed(id: String, out: MutableList<P>, w: Float, h: Float) {
    val r = java.util.Random()
    when (id) {
        "christmas" -> repeat(140) { out += P(r.nextFloat() * w, -r.nextFloat() * h, (r.nextFloat() - 0.5f) * 1.2f, 2f + r.nextFloat() * 5f, 2f + r.nextFloat() * 6f, if (r.nextFloat() < 0.85f) Color.White else if (r.nextBoolean()) Color(0xFFE11D2E) else Color(0xFF22C55E)) }
        "dark_fantasy" -> repeat(120) { out += P(r.nextFloat() * w, h + r.nextFloat() * h * 0.5f, (r.nextFloat() - 0.5f) * 1.6f, -(2f + r.nextFloat() * 5f), 2f + r.nextFloat() * 4f, if (r.nextFloat() < 0.7f) Color(0xFFF59E0B) else Color(0xFFEF4444)) }
        "samurai" -> repeat(80) { out += P(r.nextFloat() * w, -r.nextFloat() * h, 1.2f + r.nextFloat() * 2.8f, 1.6f + r.nextFloat() * 3.6f, 6f + r.nextFloat() * 8f, if (r.nextFloat() < 0.8f) Color(0xFFFBCFE8) else Color(0xFFF472B6)) }
        "galactic" -> repeat(220) { out += P(r.nextFloat() * 2 * PI.toFloat(), 0f, 4f + r.nextFloat() * 18f, 0f, 0f, if (r.nextFloat() < 0.8f) Color.White else if (r.nextBoolean()) Color(0xFF38BDF8) else Color(0xFFC084FC), r.nextFloat() * 80f) }
    }
}

// -----------------------------------------------------------------------------
// Sound: short synthesised cues and a slow generative loop for music.
// -----------------------------------------------------------------------------

object BundleSound {
    private const val RATE = 22050
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private var musicJob: Job? = null

    private class Note(val type: Int, val f0: Double, val f1: Double, val start: Double, val dur: Double, val gain: Double)

    private fun render(notes: List<Note>, noise: List<Triple<Double, Double, Double>> = emptyList()): ShortArray {
        val total = maxOf(notes.maxOfOrNull { it.start + it.dur } ?: 0.0, noise.maxOfOrNull { it.first + it.second } ?: 0.0) + 0.05
        val buf = DoubleArray((total * RATE).toInt())
        for (n in notes) {
            val s0 = (n.start * RATE).toInt(); val len = (n.dur * RATE).toInt()
            var phase = 0.0
            for (i in 0 until len) {
                val k = i.toDouble() / len
                val f = n.f0 * Math.pow(n.f1 / n.f0, k)
                phase += 2 * PI * f / RATE
                val v = when (n.type) { 1 -> if (sin(phase) >= 0) 1.0 else -1.0; 2 -> 2 * ((phase / (2 * PI)) % 1.0) - 1; 3 -> 2 * kotlin.math.abs(2 * ((phase / (2 * PI)) % 1.0) - 1) - 1; else -> sin(phase) }
                val env = minOf(1.0, i / (0.02 * RATE)) * (1 - k)
                if (s0 + i < buf.size) buf[s0 + i] += v * env * n.gain
            }
        }
        val rnd = java.util.Random()
        for ((start, dur, gain) in noise) {
            val s0 = (start * RATE).toInt(); val len = (dur * RATE).toInt()
            var prev = 0.0
            for (i in 0 until len) { val x = rnd.nextDouble() * 2 - 1; val hp = x - prev; prev = x; if (s0 + i < buf.size) buf[s0 + i] += hp * gain * (1 - i.toDouble() / len) }
        }
        return ShortArray(buf.size) { (buf[it].coerceIn(-1.0, 1.0) * 32767 * 0.8).toInt().toShort() }
    }

    private fun cue(id: String): ShortArray = when (id) {
        "christmas" -> render(listOf(1047.0, 1319.0, 1568.0, 2093.0).mapIndexed { k, f -> Note(0, f, f, 0.5 + k * 0.12, 0.6, 0.18) }, (0 until 6).map { Triple(it * 0.09, 0.12, 0.25) })
        "cyberpunk" -> render(listOf(Note(2, 110.0, 880.0, 0.0, 0.6, 0.14)) + listOf(880.0, 1320.0, 1760.0).mapIndexed { k, f -> Note(1, f, f, 0.55 + k * 0.07, 0.08, 0.08) } + Note(0, 55.0, 55.0, 0.7, 0.5, 0.3))
        "dark_fantasy" -> render(listOf(Note(2, 55.0, 55.0, 0.0, 1.6, 0.1), Note(2, 82.4, 82.4, 0.1, 1.5, 0.08), Note(0, 220.0, 110.0, 0.4, 1.2, 0.12), Note(3, 659.0, 659.0, 0.9, 1.1, 0.1), Note(3, 988.0, 988.0, 1.15, 1.1, 0.1)))
        "samurai" -> render(listOf(587.0, 659.0, 880.0, 988.0, 1175.0).mapIndexed { k, f -> Note(3, f, f, 0.35 + k * 0.11, 0.5, 0.15) }, listOf(Triple(0.0, 0.35, 0.5)))
        else -> render(listOf(Note(0, 140.0, 1400.0, 0.0, 1.2, 0.18), Note(0, 280.0, 2100.0, 0.1, 1.1, 0.09)) + listOf(523.0, 784.0, 1047.0).mapIndexed { k, f -> Note(0, f, f, 1.0 + k * 0.08, 1.2, 0.09) })
    }

    private fun play(samples: ShortArray) {
        runCatching {
            val track = AudioTrack.Builder()
                .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_GAME).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build())
                .setAudioFormat(AudioFormat.Builder().setEncoding(AudioFormat.ENCODING_PCM_16BIT).setSampleRate(RATE).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build())
                .setBufferSizeInBytes(samples.size * 2)
                .setTransferMode(AudioTrack.MODE_STATIC)
                .build()
            track.write(samples, 0, samples.size)
            track.play()
            scope.launch { delay(samples.size * 1000L / RATE + 200); runCatching { track.release() } }
        }
    }

    /** The bundle's connection sound (once). */
    fun connect(id: String) { scope.launch { play(cue(id)) } }

    private val SCALES = mapOf(
        "christmas" to (listOf(523.0, 587.0, 659.0, 784.0, 880.0, 1047.0) to 420L),
        "cyberpunk" to (listOf(220.0, 261.0, 330.0, 392.0, 440.0, 523.0) to 240L),
        "dark_fantasy" to (listOf(147.0, 175.0, 196.0, 220.0, 262.0, 294.0) to 900L),
        "samurai" to (listOf(294.0, 330.0, 440.0, 494.0, 587.0, 660.0) to 600L),
        "galactic" to (listOf(262.0, 392.0, 523.0, 659.0, 784.0, 1047.0) to 750L),
    )

    /** A bundle's music, a soft generative loop; null stops it. */
    fun music(id: String?) {
        musicJob?.cancel(); musicJob = null
        val (scale, every) = SCALES[id ?: return] ?: return
        val type = when (id) { "cyberpunk" -> 1; "dark_fantasy" -> 2; "samurai" -> 3; else -> 0 }
        musicJob = scope.launch {
            var step = 0
            val r = java.util.Random()
            while (isActive) {
                val f = scale[r.nextInt(scale.size)]
                val notes = mutableListOf(Note(type, f, f, 0.0, every * 2.2 / 1000.0, if (type == 0) 0.08 else 0.04))
                if (step % 8 == 0) notes += Note(0, scale[0] / 4, scale[0] / 4, 0.0, every * 8 / 1000.0, 0.1)
                play(render(notes))
                step++
                delay(every)
            }
        }
    }
}
