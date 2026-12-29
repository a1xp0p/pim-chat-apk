package ru.pim.chat

import java.net.URL
import javax.net.ssl.HttpsURLConnection
import org.json.JSONObject

// Публичные метаданные GitHub запрашиваем отдельно от внутреннего API PIM.
// Не передаём адрес сервера, учётные данные, токен или настройки туннеля.
object Releases {
    private const val API = "https://api.github.com/repos/a1xp0p/pim-chat-apk/releases/latest"

    fun latest(): String {
        val conn = URL(API).openConnection() as HttpsURLConnection
        try {
            conn.connectTimeout = 8000
            conn.readTimeout = 10000
            conn.instanceFollowRedirects = false
            conn.useCaches = false
            conn.setRequestProperty("Accept","application/vnd.github+json")
            conn.setRequestProperty("User-Agent","PIM-Chat-Android")
            check(conn.responseCode == 200)
            val release = JSONObject(conn.inputStream.bufferedReader().use { it.readText() })
            check(!release.getBoolean("draft") && !release.getBoolean("prerelease"))
            val tag = release.getString("tag_name")
            // Не оповещаем о выпуске, пока в нём нет готового APK для телефона.
            val assets = release.getJSONArray("assets")
            check((0 until assets.length()).any {
                val file = assets.getJSONObject(it)
                file.optString("state") == "uploaded" && file.optLong("size") > 0 &&
                    file.optString("name").endsWith(".apk",ignoreCase=true)
            })
            return tag
        } finally { conn.disconnect() }
    }
}
