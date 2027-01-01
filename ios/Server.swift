import Foundation
import Security
import CryptoKit

typealias JSON = [String: Any]
struct Failure: LocalizedError {
    let reason: String
    init(_ reason: String) { self.reason = reason }
    var errorDescription: String? { reason }
}

enum Vault {
    static let key: JSON = [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: "ru.pim.chat.login",
        kSecAttrAccount as String: "current"
    ]
    static func read() throws -> JSON {
        var query = key
        query[kSecReturnData as String] = true
        var item: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &item)
        if status == errSecItemNotFound { return [:] }
        guard status == errSecSuccess, let bytes = item as? Data,
              let saved = try JSONSerialization.jsonObject(with: bytes) as? JSON
        else { throw Failure("Связка ключей недоступна") }
        return saved
    }
    static func write(_ value: JSON?) throws {
        var status: OSStatus
        if let value = value {
            let attrs: JSON = [
                kSecValueData as String: try JSONSerialization.data(withJSONObject: value),
                kSecAttrAccessible as String: kSecAttrAccessibleWhenUnlockedThisDeviceOnly
            ]
            status = SecItemUpdate(key as CFDictionary, attrs as CFDictionary)
            if status == errSecItemNotFound {
                status = SecItemAdd(key.merging(attrs) { _, b in b } as CFDictionary, nil)
            }
        } else {
            status = SecItemDelete(key as CFDictionary)
            if status == errSecItemNotFound { return }
        }
        guard status == errSecSuccess else { throw Failure("Не удалось обновить Связку ключей") }
    }
}

struct Endpoint {
    let host: String
    let port: Int
    let secure: Bool
    let ca: String
    let root: Data?
    init(_ args: JSON) throws {
        guard let ip = args["ip"] as? String, ip.utf8.count <= 253,
              ip.split(separator: ".", omittingEmptySubsequences: false).allSatisfy({
                  $0.range(of: #"\A[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\z"#, options: .regularExpression) != nil
              }), let number = args["port"] as? Int, (1...65535).contains(number), number != 48884,
              let https = args["https"] as? Bool else { throw Failure("Проверьте адрес сервера и порт") }
        host = ip
        port = number
        secure = https
        ca = args["ca"] as? String ?? ""
        if !https {
            let octets = ip.split(separator: ".").compactMap { UInt8($0) }
            guard ca.isEmpty, octets.count == 4, octets.map({ String($0) }).joined(separator: ".") == ip,
                  octets[0] == 10 || (octets[0] == 192 && octets[1] == 168) ||
                  (octets[0] == 172 && (16...31).contains(octets[1]))
            else { throw Failure("Для HTTP нужен частный IPv4") }
        }
        if ca.isEmpty { root = nil }
        else {
            guard ca.utf8.count <= 8192, let bytes = Data(base64Encoded: ca),
                  SecCertificateCreateWithData(nil, bytes as CFData) != nil
            else { throw Failure("Неверный сертификат PIM") }
            root = bytes
        }
    }

    var metadata: JSON {
        let hash = root.map { SHA256.hash(data: $0).map { String(format: "%02x", $0) }.joined() }
        return ["ip":host, "port":port, "https":secure, "ca":ca, "fingerprint":hash ?? "",
                "direct":true, "internal":false]
    }
}

// One trust policy per endpoint. Never forward a login or bearer token on redirect.
final class Transport: NSObject, URLSessionTaskDelegate, @unchecked Sendable {
    let root: Data?
    init(_ root: Data?) { self.root = root }
    func urlSession(_ session: URLSession, task: URLSessionTask,
                    willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
    func urlSession(_ session: URLSession, didReceive challenge: URLAuthenticationChallenge,
                    completionHandler: @escaping (URLSession.AuthChallengeDisposition, URLCredential?) -> Void) {
        guard let root = root else { return completionHandler(.performDefaultHandling, nil) }
        guard challenge.protectionSpace.authenticationMethod == NSURLAuthenticationMethodServerTrust,
              let trust = challenge.protectionSpace.serverTrust,
              let cert = SecCertificateCreateWithData(nil, root as CFData),
              SecTrustSetAnchorCertificates(trust, [cert] as CFArray) == errSecSuccess,
              SecTrustSetAnchorCertificatesOnly(trust, true) == errSecSuccess,
              SecTrustEvaluateWithError(trust, nil)
        else { return completionHandler(.cancelAuthenticationChallenge, nil) }
        completionHandler(.useCredential, URLCredential(trust: trust))
    }

    static func exchange(_ action: String, _ input: JSON) async throws -> JSON {
        let resume = action == "resumeLogin"
        var args = try resume ? Vault.read() : input
        let server = try Endpoint(args)
        let probe = action == "probe"
        let download = action == "showChat" || action == "saveChat"
        let body: JSON
        if resume {
            guard let user = args["user"] as? String, let password = args.removeValue(forKey:"password") as? String
            else { throw Failure("Войдите заново") }
            body = ["op":"login", "user":user, "password":password]
        } else if probe { body = ["op":"pim_connection_test"] }
        else {
            guard let raw = args["body"] as? String,
                  let object = try JSONSerialization.jsonObject(with: Data(raw.utf8)) as? JSON
            else { throw Failure("Неверный запрос") }
            body = object
        }
        let op = body["op"] as? String
        let files = download || op == "sendfile"
        var url = URLComponents()
        url.scheme = server.secure ? "https" : "http"
        url.host = server.host
        url.port = server.port
        url.path = files ? "/v1/files" : "/v1"
        guard let target = url.url else { throw Failure("Неверный адрес") }
        var request = URLRequest(url: target, timeoutInterval: files ? 60 : 12)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField:"Content-Type")
        request.httpBody = try JSONSerialization.data(withJSONObject:body)
        let config = URLSessionConfiguration.ephemeral
#if CI_SMOKE
        config.protocolClasses = [Mock.self]
#endif
        config.urlCache = nil
        config.httpCookieStorage = nil
        config.urlCredentialStorage = nil
        if !server.secure { config.allowsCellularAccess = false }
        let session = URLSession(configuration:config, delegate:Transport(server.root), delegateQueue:nil)
        defer { session.finishTasksAndInvalidate() }
        let (data,response) = try await session.data(for:request)
        let code = (response as? HTTPURLResponse)?.statusCode ?? 0
        if probe {
            let text = String(decoding:data.prefix(1024), as:UTF8.self)
            return ["status":code, "pim":code == 422 && ["pim_connection_test","login","sync","send","group","read"].allSatisfy { text.contains($0) }]
        }
        guard code == 200 else {
            throw Failure([401:"PIM_HTTP_401",403:"PIM_REVOKED",409:"Участник занят или конференция заполнена",
                           429:"Слишком много попыток",503:"Медиасервер недоступен"][code] ?? "Ошибка PIM Server · HTTP \(code)")
        }
        guard var reply = try JSONSerialization.jsonObject(with:data) as? JSON else { throw Failure("Неверный ответ PIM Server") }
        if resume { reply["account"] = args }
        else if op == "login", reply["token"] is String {
            var entry = server.metadata
            entry["user"] = body["user"]
            entry["password"] = body["password"]
            try Vault.write(server.secure && args["remember"] as? Bool == true ? entry : nil)
        }
        return reply
    }
}
