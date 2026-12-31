package ru.pim.chat

import android.content.Context
import android.content.pm.PackageManager
import java.io.File
import java.net.URL
import java.security.MessageDigest
import javax.net.ssl.HttpsURLConnection
import org.json.JSONObject

// В WebView передаём только версию и размер. Адрес и хеш берём из одного выпуска.
object Releases {
    private const val REPO = "a1xp0p/pim-chat-apk"
    private const val API = "https://api.github.com/repos/$REPO/releases/latest"
    private const val MAX_SIZE = 256L * 1024 * 1024
    data class Apk(val tag: String, val size: Long, val hash: String, val url: URL)

    private fun <T> read(url: URL, redirects: Int = 0, consume: (HttpsURLConnection) -> T): T {
        val conn = url.openConnection() as HttpsURLConnection
        try {
            conn.connectTimeout = 10000
            conn.readTimeout = 30000
            conn.instanceFollowRedirects = false
            conn.useCaches = false
            conn.setRequestProperty("User-Agent","PIM-Chat-Android")
            conn.setRequestProperty("Accept-Encoding","identity")
            when (conn.responseCode) {
                200 -> return consume(conn)
                301,302,303,307,308 -> {
                    check(redirects > 0)
                    val next = URL(url, conn.getHeaderField("Location"))
                    check(next.protocol == "https" && next.userInfo == null &&
                        next.port in listOf(-1,443) && next.host in setOf(
                            "github.com","release-assets.githubusercontent.com","objects.githubusercontent.com"))
                    return read(next, redirects - 1, consume)
                }
                else -> error("GitHub HTTP")
            }
        } finally { conn.disconnect() }
    }

    fun latest(): Apk = read(URL(API)) { conn ->
        val release = JSONObject(conn.inputStream.bufferedReader().use { it.readText() })
        check(!release.getBoolean("draft") && !release.getBoolean("prerelease"))
        val tag = release.getString("tag_name")
        check(tag.matches(Regex("""v?\d{1,4}\.\d{1,3}\.\d{1,3}""")))
        val name = "pim-chat-${tag.removePrefix("v")}-arm64.apk"
        val assets = release.getJSONArray("assets")
        val file = (0 until assets.length()).map { assets.getJSONObject(it) }.single {
            it.optString("state") == "uploaded" && it.optString("name") == name
        }
        val size = file.getLong("size")
        check(size in 1..MAX_SIZE)
        val digest = file.getString("digest")
        check(digest.matches(Regex("sha256:[0-9a-f]{64}")))
        Apk(tag, size, digest.substringAfter(':'),
            URL("https://github.com/$REPO/releases/download/$tag/$name"))
    }

    @Suppress("DEPRECATION")
    fun download(context: Context, apk: Apk): File {
        val pm = context.packageManager
        val flags = PackageManager.GET_SIGNING_CERTIFICATES
        val current = pm.getPackageInfo(context.packageName, flags)
        val version = apk.tag.removePrefix("v")
        val (major, minor, patch) = version.split('.').map { it.toLong() }
        val code = major * 1000000 + minor * 1000 + patch
        check(code > current.longVersionCode)
        val dir = File(context.cacheDir,"updates").apply { mkdirs() }
        val target = File(dir,"$version.apk")
        dir.listFiles()?.forEach { if (it != target) it.delete() }
        try {
            val digest = MessageDigest.getInstance("SHA-256")
            read(apk.url, 4) { conn ->
                conn.inputStream.use { input ->
                    target.outputStream().use { output ->
                        val buffer = ByteArray(65536)
                        var total = 0L
                        while (true) {
                            val count = input.read(buffer)
                            if (count < 0) break
                            total += count
                            check(total <= apk.size && !Thread.currentThread().isInterrupted)
                            digest.update(buffer,0,count)
                            output.write(buffer,0,count)
                        }
                        check(total == apk.size)
                    }
                }
            }
            check(digest.digest().joinToString("") { "%02x".format(it) } == apk.hash)
            val info = checkNotNull(pm.getPackageArchiveInfo(target.path, flags))
            check(info.packageName == context.packageName && info.versionName == version &&
                info.longVersionCode == code)
            val signers = checkNotNull(current.signingInfo).apkContentsSigners.toSet()
            check(signers.isNotEmpty() && checkNotNull(info.signingInfo).apkContentsSigners.toSet() == signers)
            return target
        } catch (e: Exception) {
            target.delete()
            throw e
        }
    }
}
