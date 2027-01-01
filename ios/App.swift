import UIKit
import WebKit
import AVFoundation
import CoreImage
import ImageIO

@main
final class App: UIResponder, UIApplicationDelegate {
    var window: UIWindow?
    func application(_ application: UIApplication,
                     didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        let window = UIWindow(frame: UIScreen.main.bounds)
        window.rootViewController = ChatController()
        window.makeKeyAndVisible()
        self.window = window
        return true
    }
}

final class ChatController: UIViewController, WKNavigationDelegate, WKScriptMessageHandlerWithReply, WKUIDelegate {
    let index = Bundle.main.bundleURL.appendingPathComponent("ui/index.html")
    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(red:0.063, green:0.243, blue:0.239, alpha:1)
        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        config.userContentController.addScriptMessageHandler(self, contentWorld:.page, name:"pim")
        let web = WKWebView(frame:.zero, configuration:config)
        web.navigationDelegate = self
        web.uiDelegate = self
        web.translatesAutoresizingMaskIntoConstraints = false
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.scrollView.isScrollEnabled = false
        view.addSubview(web)
        let safe = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            web.leadingAnchor.constraint(equalTo:safe.leadingAnchor),
            web.trailingAnchor.constraint(equalTo:safe.trailingAnchor),
            web.topAnchor.constraint(equalTo:safe.topAnchor),
            web.bottomAnchor.constraint(equalTo:view.keyboardLayoutGuide.topAnchor)
        ])
        web.loadFileURL(index, allowingReadAccessTo:index.deletingLastPathComponent())
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        decisionHandler(action.targetFrame?.isMainFrame == true && action.request.url == index ? .allow : .cancel)
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        guard message.frameInfo.isMainFrame, message.webView?.url == index,
              let input = message.body as? JSON, let action = input["action"] as? String,
              let args = input["data"] as? JSON else { return replyHandler(nil,"Нет доступа") }
        Task { @MainActor in
            do {
                let result = try await handle(action,args)
                replyHandler(result,nil)
            } catch { replyHandler(nil,error.localizedDescription) }
        }
    }

    func handle(_ action: String, _ args: JSON) async throws -> Any {
        switch action {
#if CI_SMOKE
        case "smoke":
            let file = FileManager.default.urls(for:.documentDirectory,in:.userDomainMask)[0].appendingPathComponent("result")
            try (args["result"] as? String ?? "FAIL").write(to:file,atomically:true,encoding:.utf8)
#endif
        case "version":
            let version = Bundle.main.object(forInfoDictionaryKey:"CFBundleShortVersionString") as? String ?? ""
            return "PIM Chat \(version) · iOS"
        case "restore":
            var account = try Vault.read()
            account.removeValue(forKey:"password")
            return account
        case "forget":
            try Vault.write(nil)
        case "scanServer":
            guard let raw = args["image"] as? String, let data = Data(base64Encoded:raw),
                  let image = CIImage(data:data),
                  let scanner = CIDetector(ofType:CIDetectorTypeQRCode, context:nil, options:[CIDetectorAccuracy:CIDetectorAccuracyHigh]),
                  let code = scanner.features(in:image).first as? CIQRCodeFeature,
                  let text = code.messageString, var object = try JSONSerialization.jsonObject(with:Data(text.utf8)) as? JSON
            else { throw Failure("На фото не найден QR-код PIM Server") }
            object["ip"] = object["host"]
            object["https"] = true
            return try Endpoint(object).metadata
        case "callService":
            let audio = AVAudioSession.sharedInstance()
            switch args["mode"] as? String {
            case "start":
                try audio.setCategory(.playAndRecord, mode:.voiceChat, options:[.allowBluetooth])
                try audio.setActive(true)
            case "stop": try audio.setActive(false,options:.notifyOthersOnDeactivation)
            case "speaker": try audio.overrideOutputAudioPort(.speaker)
            case "normal": try audio.overrideOutputAudioPort(.none)
            default: throw Failure("Неизвестный режим аудио")
            }
        case "post","probe","resumeLogin":
            return try await Transport.exchange(action,args)
        case "saveChat","showChat":
            let result = try await Transport.exchange(action,args)
            guard let name = result["name"] as? String, name == args["name"] as? String,
                  let raw = result["bytes"] as? String, let data = Data(base64Encoded:raw),
                  data.count <= 8388608, data.count == args["size"] as? Int
            else { throw Failure("Неверное вложение") }
            if action == "showChat" {
                let options: JSON = [kCGImageSourceCreateThumbnailFromImageAlways as String:true,
                                     kCGImageSourceCreateThumbnailWithTransform as String:true,
                                     kCGImageSourceThumbnailMaxPixelSize as String:1024]
                guard let source = CGImageSourceCreateWithData(data as CFData,nil),
                      let image = CGImageSourceCreateThumbnailAtIndex(source,0,options as CFDictionary),
                      let jpeg = UIImage(cgImage:image).jpegData(compressionQuality:0.84)
                else { throw Failure("Нет предпросмотра") }
                return ["jpeg":jpeg.base64EncodedString()]
            }
            guard !name.isEmpty, name != ".", name != "..", !name.contains("/"), !name.contains("\\"),
                  !name.contains("\0"), presentedViewController == nil else { throw Failure("Не удалось открыть файл") }
            let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
            try FileManager.default.createDirectory(at:folder,withIntermediateDirectories:false)
            let file = folder.appendingPathComponent(name)
            try data.write(to:file, options:.completeFileProtection)
            let sheet = UIActivityViewController(activityItems:[file],applicationActivities:nil)
            sheet.popoverPresentationController?.sourceView = view
            sheet.completionWithItemsHandler = { _,_,_,_ in try? FileManager.default.removeItem(at:folder) }
            present(sheet,animated:true)
        default: throw Failure("Неизвестная команда")
        }
        return JSON()
    }
}
