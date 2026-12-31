package ru.pim.chat

import android.os.Bundle
import android.webkit.WebView
import androidx.activity.OnBackPressedCallback
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

class MainActivity : TauriActivity() {
    override fun onResume() {
        super.onResume()
        ChatService.visibility(true)
        // После остановки процесса восстанавливаем только ранее включённую
        // доставку. Запрашивать разрешение можно лишь по кнопке в настройках.
        runCatching { LoginVault(this,"telegram").read() }.getOrNull()?.let { cfg ->
            if (cfg.optBoolean("background")) runCatching { TelegramService.sync(this,cfg) }
        }
    }

    override fun onPause() {
        ChatService.visibility(false)
        super.onPause()
    }

    // Назад возвращает из переписки к списку, на главном экране сворачивает приложение.
    override fun onWebViewCreate(webView: WebView) {
        super.onWebViewCreate(webView)
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                webView.evaluateJavascript("window.pimBack?.()", {
                    if (it != "true") moveTaskToBack(true)
                })
            }
        })
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // Оставляем место под клавиатуру и системные панели Android.
        ViewCompat.setOnApplyWindowInsetsListener(findViewById(android.R.id.content)) { view, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or
                WindowInsetsCompat.Type.ime() or WindowInsetsCompat.Type.displayCutout())
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            WindowInsetsCompat.CONSUMED
        }
    }
}
