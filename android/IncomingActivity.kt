package ru.pim.chat

import android.app.Activity
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.os.SystemClock
import android.view.Gravity
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView

class DeliveryReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_BOOT_COMPLETED && intent.action != Intent.ACTION_MY_PACKAGE_REPLACED) return
        if (!ChatService.canRestore(context) || ChatService.enabled) return
        val alerts = ChatAlerts(context)
        if (alerts.allowed() || alerts.callsAllowed()) {
            // Прошивка может запретить автоматический запуск фоновой службы.
            runCatching { context.startForegroundService(Intent(context,ChatService::class.java)) }
        }
    }
}

// Переписка и кнопки ответа остаются в обычном окне за блокировкой Android.
class IncomingActivity : Activity() {
    private lateinit var panel: LinearLayout
    private val checkCall = object : Runnable {
        override fun run() {
            if (SystemClock.elapsedRealtime() >= ChatAlerts.ringingUntil) finishAndRemoveTask()
            else panel.postDelayed(this,500)
        }
    }

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        panel = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setBackgroundColor(0xff102433.toInt())
        }
        panel.addView(TextView(this).apply {
            text = "PIM Chat\nВходящий звонок"
            textSize = 26f
            gravity = Gravity.CENTER
            setPadding(0,0,0,(48 * resources.displayMetrics.density).toInt())
        })
        panel.addView(Button(this).apply {
            text = "Открыть для ответа"
            setOnClickListener {
                startActivity(Intent(this@IncomingActivity,MainActivity::class.java)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP))
                finishAndRemoveTask()
            }
        })
        panel.addView(Button(this).apply {
            text = "Отключить звук"
            setOnClickListener {
                ChatAlerts(this@IncomingActivity).silence()
                finishAndRemoveTask()
            }
        })
        setContentView(panel)
    }

    override fun onStart() {
        super.onStart()
        checkCall.run()
    }

    override fun onStop() {
        panel.removeCallbacks(checkCall)
        super.onStop()
    }
}
