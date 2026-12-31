package ru.pim.chat

import android.app.Service
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import org.json.JSONObject
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

// Telegram работает независимо от соединения PIM и его VPN.
// Ни конфигурация, ни тексты сообщений не попадают в Intent.
@androidx.annotation.Keep
class TelegramService : Service() {
    companion object {
        const val STATUS = 201
        const val INBOX = 202
        fun sync(c: Context, cfg: JSONObject?) {
            val intent = Intent(c,TelegramService::class.java)
            if (cfg?.optBoolean("background") == true && cfg.has("key") &&
                (cfg.optJSONArray("receive")?.length() ?: 0) > 0 && ChatAlerts(c).allowed()) {
                c.startForegroundService(intent)
            } else {
                c.stopService(intent)
                c.getSystemService(NotificationManager::class.java).cancel(INBOX)
            }
        }
    }

    private external fun pollTelegram(config: String): String
    private val worker = Executors.newSingleThreadScheduledExecutor()
    private lateinit var alerts: ChatAlerts
    private lateinit var vault: LoginVault
    @Volatile private var running = false
    private var delay = 30L
    override fun onBind(intent: Intent?) = null
    override fun onCreate() {
        super.onCreate()
        alerts = ChatAlerts(this)
        vault = LoginVault(this,"telegram")
        startForeground(STATUS,alerts.status("Telegram · проверка сообщений"))
        // При восстановлении самой службы Android ещё не создавал Activity.
        System.loadLibrary("pim_chat_lib")
    }
    override fun onStartCommand(intent: Intent?, flags: Int, id: Int): Int {
        if (!running) {
            running = true
            worker.execute { poll() }
        }
        return START_STICKY
    }
    private fun poll() {
        if (!running) return
        try {
            val config = vault.read()
            if (config == null || !config.optBoolean("background") || !alerts.allowed()) {
                stopSelf()
                return
            }
            val result = JSONObject(pollTelegram(config.toString()))
            // Между чтением и ответом мог измениться отбор или завершиться сеанс.
            if (running && config.toString() == vault.read()?.toString()) {
                val count = result.getInt("count")
                val watermark = result.getString("stamp")
                val cursors = LoginVault(this,"telegram_cursor")
                val old = cursors.read()
                val changed = old?.optString("stamp") != watermark
                // Уменьшение счётчика при чтении на другом устройстве не является новым письмом.
                val prior = old?.optString("stamp").orEmpty().split(',').toSet()
                val fresh = watermark.split(',').any { it.isNotEmpty() && it !in prior }
                val manager = getSystemService(NotificationManager::class.java)
                if (count == 0) manager.cancel(INBOX)
                else if (changed || count != old?.optInt("count"))
                    manager.notify(INBOX,alerts.telegram(count,!fresh))
                if (changed || count != old?.optInt("count")) cursors.save(result)
                manager.notify(STATUS,alerts.status("Telegram · непрочитанных $count"))
            }
            delay = 30L
        } catch (_: Exception) {
            // Отсутствие сети не обнуляет счётчик и не создаёт повторный сигнал.
            delay = (delay * 2).coerceAtMost(300L)
            if (running) getSystemService(NotificationManager::class.java)
                .notify(STATUS,alerts.status("Telegram · повтор через $delay с"))
        }
        if (running && !worker.isShutdown) worker.schedule({ poll() }, delay, TimeUnit.SECONDS)
    }
    override fun onDestroy() {
        running = false
        worker.shutdownNow()
        super.onDestroy()
    }
}
