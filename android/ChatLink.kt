package ru.pim.chat

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.VpnService
import com.wireguard.android.backend.GoBackend
import com.wireguard.android.backend.Tunnel
import com.wireguard.config.Config
import java.net.HttpURLConnection
import java.net.InetAddress
import java.net.Proxy
import java.net.URL

// Туннель принадлежит процессу. Поворот экрана или закрытие Activity
// не должны создавать второй GoBackend и обрывать работу службы.
object ChatLink : Tunnel {
    private var backend: GoBackend? = null
    @Volatile var active: Config? = null
        private set
    @Volatile var up = false
        private set
    override fun getName() = "PIM"
    override fun onStateChange(state: Tunnel.State) { up = state == Tunnel.State.UP }

    @Synchronized fun connect(context: Context, profile: Config) {
        require(profile.getInterface().includedApplications == setOf(context.packageName))
        check(VpnService.prepare(context) == null)
        if (up && profile == active) return
        val go = backend ?: GoBackend(context.applicationContext).also { backend = it }
        check(go.setState(this, Tunnel.State.UP, profile) == Tunnel.State.UP)
        active = profile
    }

    @Synchronized fun disconnect() {
        if (up) backend?.setState(this, Tunnel.State.DOWN, null)
        active = null
    }

    // Проверяем активную сеть перед каждым запросом и привязываем к ней сокет.
    fun network(context: Context, ip: String, port: Int, internal: Boolean, direct: Boolean, https: Boolean, vpnOnly: Boolean = false): Network {
        require(!direct || (!internal && !vpnOnly))
        require(port in 1..65535 && port != 48884)
        require(ip.length in 1..253 && ip.split('.').all {
            it.matches(Regex("[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?"))
        })
        if (!https) {
            require(ip.matches(Regex("""\d{1,3}(\.\d{1,3}){3}""")))
            val address = InetAddress.getByName(ip)
            require(address.isSiteLocalAddress && address.hostAddress == ip)
        }
        val cm = context.getSystemService(ConnectivityManager::class.java)
        val net = cm.activeNetwork ?: throw Unavailable("Нет активной сети")
        val caps = cm.getNetworkCapabilities(net) ?: throw Unavailable("Сеть недоступна")
        if (direct && https) return net
        if (direct) {
            if (!caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_VPN) ||
                caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN) ||
                !(caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) ||
                  caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)))
                throw Unavailable("Подключитесь к доверенной сети Wi-Fi или Ethernet без VPN.")
            if (cm.getLinkProperties(net)?.routes?.any { it.matches(net.getByName(ip)) } != true)
                throw Unavailable("Нет маршрута к серверу в локальной сети.")
            return net
        }
        if (!caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN) ||
            (internal && (!up || VpnService.prepare(context) != null)))
            throw Unavailable("VPN недоступен для PIM. Включите туннель и проверьте список приложений.")
        if (!vpnOnly) {
            val routes = cm.getLinkProperties(net)?.routes.orEmpty()
            if (net.getAllByName(ip).any { address -> routes.none { it.matches(address) } })
                throw Unavailable("Нет маршрута через VPN. Проверьте AllowedIPs для адреса сервера.")
        }
        return net
    }

    fun root(value: String): java.security.cert.X509Certificate {
        require(value.length in 1..8192)
        val der = android.util.Base64.decode(value,android.util.Base64.DEFAULT)
        val cert = java.security.cert.CertificateFactory.getInstance("X.509")
            .generateCertificate(der.inputStream()) as java.security.cert.X509Certificate
        require(cert.basicConstraints >= 0)
        cert.checkValidity()
        return cert
    }
    class Unavailable(message: String): Exception(message)
    fun connection(net: Network, ip: String, port: Int, https: Boolean, ca: String, files: Boolean = false): HttpURLConnection {
        val path = if (files) "/v1/files" else "/v1"
        require(https || ca.isEmpty())
        val scheme = if (https) "https" else "http"
        return (net.openConnection(URL("$scheme://$ip:$port$path"), Proxy.NO_PROXY) as HttpURLConnection).apply {
            // Собственный корень применяется только к этому соединению.
            // Проверку SAN выполняет штатный HttpsURLConnection.
            if (ca.isNotEmpty()) {
                val cert = root(ca)
                val store = java.security.KeyStore.getInstance(java.security.KeyStore.getDefaultType())
                store.load(null,null)
                store.setCertificateEntry("pim",cert)
                val factory = javax.net.ssl.TrustManagerFactory.getInstance(javax.net.ssl.TrustManagerFactory.getDefaultAlgorithm())
                factory.init(store)
                val tls = javax.net.ssl.SSLContext.getInstance("TLS")
                tls.init(null,factory.trustManagers,null)
                (this as javax.net.ssl.HttpsURLConnection).sslSocketFactory = tls.socketFactory
            }
            connectTimeout = 6000
            readTimeout = if (files) 60000 else 12000
            instanceFollowRedirects = false
            requestMethod = "POST"
            doOutput = true
            setRequestProperty("Content-Type","application/json")
        }
    }
}
