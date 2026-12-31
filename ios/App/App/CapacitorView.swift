import SwiftUI
import UIKit
import Capacitor
import Security

public struct CapacitorView: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> CAPBridgeViewController {
        SecureBridgeViewController()
    }

    public func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {}
}

final class SecureBridgeViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        bridge?.registerPluginInstance(SecureAuthStoragePlugin())
        bridge?.registerPluginInstance(SensitiveClipboardPlugin())
        bridge?.registerPluginInstance(SecureChatOutboxPlugin())
    }
}

@objc(SecureAuthStoragePlugin)
public final class SecureAuthStoragePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "SecureAuthStoragePlugin"
    public let jsName = "SecureAuthStorage"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "getItem", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setItem", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "removeItem", returnType: CAPPluginReturnPromise)
    ]

    private let service = "app.pomodolist.mobile.auth.v1"
    private let queue = DispatchQueue(label: "pomodolist.secure-auth")
    private let failure = "AUTH_STORAGE_UNAVAILABLE"

    private func query(_ call: CAPPluginCall) -> [String: Any]? {
        guard let key = call.getString("key"),
              key.range(of: "^sb-[a-zA-Z0-9_-]{1,100}-auth-token(?:-code-verifier|-user|-flows-code-verifier|-native-pending-flow|-native-recovery|-native-push|-flow-[a-zA-Z0-9_-]{8,64}-code-verifier)?$", options: .regularExpression) != nil
        else { return nil }
        return [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: key,
            kSecAttrSynchronizable as String: false
        ]
    }

    @objc public func getItem(_ call: CAPPluginCall) {
        queue.async {
            guard var query = self.query(call) else { call.reject(self.failure); return }
            query[kSecReturnData as String] = true
            query[kSecMatchLimit as String] = kSecMatchLimitOne
            var result: CFTypeRef?
            let status = SecItemCopyMatching(query as CFDictionary, &result)
            if status == errSecItemNotFound {
                call.resolve(["value": NSNull()]); return
            }
            guard status == errSecSuccess,
                  let bytes = result as? Data,
                  let value = String(data: bytes, encoding: .utf8)
            else { call.reject(self.failure); return }
            call.resolve(["value": value])
        }
    }

    @objc public func setItem(_ call: CAPPluginCall) {
        queue.async {
            guard var query = self.query(call),
                  let raw = call.getString("value"),
                  let value = raw.data(using: .utf8)
            else { call.reject(self.failure); return }
            let attributes: [String: Any] = [
                kSecValueData as String: value,
                kSecAttrAccessible as String: kSecAttrAccessibleWhenUnlockedThisDeviceOnly
            ]
            var status = SecItemUpdate(query as CFDictionary, attributes as CFDictionary)
            if status == errSecItemNotFound {
                query.merge(attributes) { _, new in new }
                status = SecItemAdd(query as CFDictionary, nil)
            }
            guard status == errSecSuccess else {
                if let originalQuery = self.query(call) { SecItemDelete(originalQuery as CFDictionary) }
                call.reject(self.failure); return
            }
            call.resolve()
        }
    }

    @objc public func removeItem(_ call: CAPPluginCall) {
        queue.async {
            guard let query = self.query(call) else { call.reject(self.failure); return }
            let status = SecItemDelete(query as CFDictionary)
            guard status == errSecSuccess || status == errSecItemNotFound
            else { call.reject(self.failure); return }
            call.resolve()
        }
    }
}

// Official Clipboard plugin lacks local-only/expiration options. This
// first-party bridge is called only for a user-initiated vault/recovery copy.
@objc(SensitiveClipboardPlugin)
public final class SensitiveClipboardPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "SensitiveClipboardPlugin"
    public let jsName = "SensitiveClipboard"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "copy", returnType: CAPPluginReturnPromise)
    ]

    @objc public func copy(_ call: CAPPluginCall) {
        guard let value = call.getString("value"), value.utf8.count <= 10 * 1024 * 1024 else {
            call.reject("CLIPBOARD_UNAVAILABLE"); return
        }
        DispatchQueue.main.async {
            UIPasteboard.general.setItems([["public.utf8-plain-text": value]], options: [
                .localOnly: true,
                .expirationDate: Date().addingTimeInterval(60)
            ])
            call.resolve()
        }
    }
}
