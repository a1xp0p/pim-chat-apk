package ru.pim.chat

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.provider.Settings

// Служебный канал всегда тихий. Звук сообщений пользователь меняет в Android.
// Текст переписки, адрес сервера и отправитель не попадают на экран блокировки.
class ChatAlerts(private val context: Context) {
    companion object {
        const val MESSAGES = "pim.messages"
        const val CALLS = "pim.calls"
        private const val CALL_ID = 106
        @Volatile private var invitation: String? = null
        fun currentCall() = invitation?.takeIf { android.os.SystemClock.elapsedRealtime() < ringingUntil }
        @Volatile var ringingUntil = 0L
            private set
        const val SERVICE_ID = 101
        private const val STATUS = "pim.connection"
        private const val INBOX_ID = 102
    }
    private val manager = context.getSystemService(NotificationManager::class.java)
    private val open = PendingIntent.getActivity(context, 0,
        Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

    init {
        manager.createNotificationChannel(NotificationChannel(STATUS,"Соединение с сервером",
            NotificationManager.IMPORTANCE_LOW).apply {
            setSound(null,null)
            setShowBadge(false)
        })
        manager.createNotificationChannel(NotificationChannel(MESSAGES,"Новые сообщения",
            NotificationManager.IMPORTANCE_HIGH).apply {
            setSound(Settings.System.DEFAULT_NOTIFICATION_URI,AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build())
            lockscreenVisibility = Notification.VISIBILITY_PRIVATE
            enableVibration(true)
        })
        manager.createNotificationChannel(NotificationChannel(CALLS,"Входящие звонки",
            NotificationManager.IMPORTANCE_HIGH).apply {
            setSound(Settings.System.DEFAULT_RINGTONE_URI,AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE).build())
            enableVibration(true)
            lockscreenVisibility = Notification.VISIBILITY_PUBLIC
        })
    }

    fun allowed() = manager.areNotificationsEnabled() &&
        manager.getNotificationChannel(MESSAGES).importance != NotificationManager.IMPORTANCE_NONE

    fun callsAllowed() = manager.areNotificationsEnabled() &&
        manager.getNotificationChannel(CALLS).importance != NotificationManager.IMPORTANCE_NONE

    fun banners(channel: String) = manager.getNotificationChannel(channel).importance >= NotificationManager.IMPORTANCE_HIGH
    fun fullScreen() = android.os.Build.VERSION.SDK_INT < 34 || manager.canUseFullScreenIntent()

    fun audible() = allowed() && manager.getNotificationChannel(MESSAGES).let {
        it.importance >= NotificationManager.IMPORTANCE_DEFAULT && it.sound != null
    }

    private fun base(channel: String) = Notification.Builder(context,channel)
        .setContentTitle("PIM Chat").setSmallIcon(R.drawable.chat_notice)
        .setContentIntent(open).setVisibility(Notification.VISIBILITY_PRIVATE)

    private fun callScreen() = PendingIntent.getActivity(context,1,Intent(context,IncomingActivity::class.java),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

    fun status(text: String, lockedCall: Boolean = false): Notification = base(STATUS).setContentText(text)
        .setContentIntent(if (lockedCall) callScreen() else open)
        .setOngoing(true).setOnlyAlertOnce(true).setShowWhen(false)
        .setCategory(Notification.CATEGORY_SERVICE).build()

    fun update(text: String) = manager.notify(SERVICE_ID,status(text))

    fun alert(test: Boolean = false) {
        if (!allowed()) return
        val notice = base(MESSAGES).setAutoCancel(true).setCategory(Notification.CATEGORY_MESSAGE)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setContentText(if (test) "Проверка звука PIM Chat" else "Есть новые сообщения")
        if (test) notice.setTimeoutAfter(8000)
        manager.notify(if (test) 103 else INBOX_ID,notice.build())
    }
    fun incoming(id: String?) = synchronized(Companion) {
        if (id != null && id == invitation) return@synchronized
        if (invitation != null || id == null) silence()
        invitation = null
        if (id == null || !callsAllowed() || IncomingActivity.inCall) return@synchronized
        val screen = callScreen()
        val notice = base(CALLS).setContentText("Входящий звонок PIM")
            .setContentIntent(screen)
            .setVisibility(Notification.VISIBILITY_PUBLIC).setCategory(Notification.CATEGORY_CALL)
            .setOngoing(true).setTimeoutAfter(45000)
        if (fullScreen()) notice.setFullScreenIntent(screen,true)
        invitation = id
        ringingUntil = android.os.SystemClock.elapsedRealtime() + 45000
        manager.notify(CALL_ID,notice.build().apply { flags = flags or Notification.FLAG_INSISTENT })
    }
    fun silence() = synchronized(Companion) {
        ringingUntil = 0L
        manager.cancel(CALL_ID)
    }
    fun clear() {manager.cancel(INBOX_ID); incoming(null)}

    // Уведомления Telegram не содержат имён собеседников или текста.
    fun telegram(count: Int, silent: Boolean): Notification = base(MESSAGES)
        .setContentTitle("PIM · Telegram").setContentText("Непрочитанных сообщений — $count")
        .setNumber(count).setAutoCancel(true).setOnlyAlertOnce(silent)
        .setCategory(Notification.CATEGORY_MESSAGE).build()
}
