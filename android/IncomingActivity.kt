package ru.pim.chat

import android.app.Activity
import android.Manifest
import android.content.pm.PackageManager
import android.webkit.*
import android.view.WindowManager
import android.widget.Toast
import java.util.concurrent.Executors
import org.json.JSONObject
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Bundle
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

// Отдельное окно и отдельный WebView. Основное окно остаётся за блокировкой.
class IncomingActivity : Activity() {
    companion object {
        @Volatile var inCall = false
            private set
    }
    private lateinit var panel: LinearLayout
    private lateinit var title: TextView
    private lateinit var mute: Button
    private val worker = Executors.newSingleThreadExecutor()
    private var web: WebView? = null
    private var invitation: String? = null
    private var transport: ((JSONObject) -> JSONObject)? = null
    private var joining = false // Только поток worker.
    private var talking = false
    private var muted = false
    private val checkCall = object : Runnable {
        override fun run() {
            if (talking) return
            if (invitation == null || invitation != ChatAlerts.currentCall()) finishAndRemoveTask()
            else panel.postDelayed(this,500)
        }
    }

    private fun button(label: String, action: () -> Unit): Button {
        val button = Button(this).apply {
            text = label
            filterTouchesWhenObscured = true
            setOnClickListener { action() }
        }
        panel.addView(button)
        return button
    }

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        invitation = ChatAlerts.currentCall()
        panel = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setBackgroundColor(0xff102433.toInt())
        }
        title = TextView(this).apply {
            text = "PIM Chat\nВходящий звонок"
            textSize = 26f
            gravity = Gravity.CENTER
            setPadding(0,0,0,(38 * resources.displayMetrics.density).toInt())
        }
        panel.addView(title)
        if (hasMic()) button("Ответить голосом") { respond(true) }
        button(if (hasMic()) "Открыть в PIM Chat" else "Разблокировать для доступа к микрофону") {
            startActivity(Intent(this,MainActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP))
            finishAndRemoveTask()
        }
        button("Отклонить") { respond(false) }
        button("Отключить звук") {
            ChatAlerts(this).silence()
            finishAndRemoveTask()
        }
        setContentView(panel)
    }

    private fun hasMic() = checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED

    private fun respond(answer: Boolean) {
        if (isFinishing || talking || inCall || CallService.active) return
        val send = runCatching { ChatService.callTransport(requireNotNull(invitation)) }
            .getOrElse { finishAndRemoveTask(); return }
        ChatAlerts(this).silence()
        if (!answer) {
            worker.execute { runCatching { send(JSONObject().put("action","decline")) } }
            finishAndRemoveTask()
            return
        }
        transport = send
        talking = true
        inCall = true
        panel.removeCallbacks(checkCall)
        panel.removeAllViews()
        title.text = "PIM Chat\nСоединение…"
        panel.addView(title)
        mute = button("Выключить микрофон") {
            muted = !muted
            web?.evaluateJavascript("mute($muted)",null)
            mute.text = if (muted) "Включить микрофон" else "Выключить микрофон"
        }
        mute.isEnabled = false
        button("Завершить") { hangUp() }
        try {
            check(hasMic())
            startForegroundService(Intent(this,CallService::class.java))
            startAudio()
        } catch (_: Exception) { hangUp(true) }
    }

    private fun startAudio() {
        val view = WebView(this)
        web = view
        // Только встроенный код звонков. Нет навигации, внешних страниц или доступа к файлам.
        view.settings.apply {
            javaScriptEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            mediaPlaybackRequiresUserGesture = false
        }
        view.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(v: WebView, request: WebResourceRequest) = true
            override fun shouldInterceptRequest(v: WebView, request: WebResourceRequest) =
                WebResourceResponse("text/plain","utf-8",null)
        }
        view.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(request: PermissionRequest) {
                if (talking && hasMic() && request.origin.scheme == "https" &&
                    request.origin.host == "locked.pim.invalid" &&
                    request.resources.contentEquals(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE)))
                    request.grant(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE))
                else request.deny()
            }
        }
        view.addJavascriptInterface(Bridge(),"Locked")
        panel.addView(view,1,1)
        fun source(id: Int) = resources.openRawResource(id).bufferedReader().use { it.readText() }
        val html = "<!doctype html><meta charset=utf-8><body><script>" +
            source(R.raw.calls) + "\n" + source(R.raw.locked_call) + "</script>"
        view.loadDataWithBaseURL("https://locked.pim.invalid/",html,"text/html","UTF-8",null)
        panel.postDelayed({ if (talking && !mute.isEnabled) hangUp(true) },45000)
    }

    private inner class Bridge {
        @JavascriptInterface fun signal(n: Int, json: String) = runOnUiThread {
            if (!talking) return@runOnUiThread
            val send = transport ?: return@runOnUiThread
            worker.execute {
                val reply = runCatching {
                    val command = JSONObject(json)
                    when (command.getString("action")) {
                        "join" -> { check(!joining); joining = true }
                        "offer","poll" -> check(joining)
                        else -> error("command")
                    }
                    send(command).toString()
                }.getOrNull()
                runOnUiThread {
                    if (talking) web?.evaluateJavascript("complete($n,$reply)",null)
                }
            }
        }

        @JavascriptInterface fun connected(live: Boolean) = runOnUiThread {
            if (talking) {
                title.text = if (live) "PIM Chat\nРазговор" else "PIM Chat\nВосстановление связи…"
                if (live) mute.isEnabled = true
            }
        }

        @JavascriptInterface fun ended() = runOnUiThread { if (talking) hangUp(!mute.isEnabled) }
    }

    private fun hangUp(failed: Boolean = false) {
        if (!talking) return
        talking = false
        inCall = false
        web?.let { panel.removeView(it); it.destroy() }
        web = null
        stopService(Intent(this,CallService::class.java))
        val send = transport
        worker.execute {
            if (joining && send != null) runCatching { send(JSONObject().put("action","leave")) }
        }
        if (failed) Toast.makeText(this,"Не удалось подключиться к звонку",Toast.LENGTH_SHORT).show()
        if (!isFinishing && !isDestroyed) finishAndRemoveTask()
    }

    override fun onStart() {
        super.onStart()
        checkCall.run()
    }

    override fun onStop() {
        panel.removeCallbacks(checkCall)
        super.onStop()
    }

    override fun onDestroy() {
        hangUp()
        worker.shutdown()
        super.onDestroy()
    }
}
