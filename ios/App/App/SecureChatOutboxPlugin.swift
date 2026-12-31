import Foundation
import Capacitor
import CryptoKit
import Security

@objc(SecureChatOutboxPlugin)
public final class SecureChatOutboxPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "SecureChatOutboxPlugin"
    public let jsName = "SecureChatOutbox"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "read", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "write", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clear", returnType: CAPPluginReturnPromise)
    ]

    private static let queue = DispatchQueue(label: "pomodolist.secure-chat-outbox.v1")
    private let namespace = "app.pomodolist.mobile.chat-outbox.v1"
    private let failure = "CHAT_OUTBOX_UNAVAILABLE"
    private let maxBytes = 262144
    private let formatVersion: UInt8 = 1
    private let envelopeOverhead = 1 + 12 + 16
    private enum StorageError: Error { case unavailable }

    private func account(_ call: CAPPluginCall) throws -> String {
        guard let value = call.getString("accountId"),
              value.range(of: "^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$", options: .regularExpression) != nil,
              let uuid = UUID(uuidString: value)
        else { throw StorageError.unavailable }
        return uuid.uuidString.lowercased()
    }

    private func query(_ account: String) -> [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: namespace,
            kSecAttrAccount as String: account,
            kSecAttrSynchronizable as String: false
        ]
    }

    private func key(_ account: String, create: Bool) throws -> SymmetricKey {
        let base = query(account)
        var search = base
        search[kSecReturnData as String] = true
        search[kSecMatchLimit as String] = kSecMatchLimitOne
        var result: CFTypeRef?
        let status = SecItemCopyMatching(search as CFDictionary, &result)
        if status == errSecSuccess {
            guard let bytes = result as? Data, bytes.count == 32 else { throw StorageError.unavailable }
            return SymmetricKey(data: bytes)
        }
        guard status == errSecItemNotFound, create else { throw StorageError.unavailable }
        let generated = SymmetricKey(size: .bits256)
        let bytes = generated.withUnsafeBytes { Data($0) }
        var insert = base
        insert[kSecValueData as String] = bytes
        insert[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        let added = SecItemAdd(insert as CFDictionary, nil)
        if added == errSecDuplicateItem { return try key(account, create: false) }
        guard added == errSecSuccess else { throw StorageError.unavailable }
        return generated
    }

    private func aad(_ account: String) -> Data {
        Data((namespace + "." + account).utf8)
    }

    private func file(_ account: String) throws -> URL {
        let manager = FileManager.default
        let applicationSupport = try manager.url(for: .applicationSupportDirectory, in: .userDomainMask,
                                                 appropriateFor: nil, create: true)
        var directory = applicationSupport.appendingPathComponent("secure-chat-outbox-v1", isDirectory: true)
        try manager.createDirectory(at: directory, withIntermediateDirectories: true,
                                    attributes: [.protectionKey: FileProtectionType.complete])
        try manager.setAttributes([.protectionKey: FileProtectionType.complete], ofItemAtPath: directory.path)
        var metadata = URLResourceValues()
        metadata.isExcludedFromBackup = true
        try directory.setResourceValues(metadata)
        guard try directory.resourceValues(forKeys: [.isExcludedFromBackupKey]).isExcludedFromBackup == true
        else { throw StorageError.unavailable }
        return directory.appendingPathComponent(account + ".gcm", isDirectory: false)
    }

    // Never mistake locked/protected, unreadable or corrupt content for an empty outbox.
    private func size(_ file: URL) throws -> Int? {
        do {
            let attrs = try FileManager.default.attributesOfItem(atPath: file.path)
            guard attrs[.type] as? FileAttributeType == .typeRegular,
                  let count = attrs[.size] as? NSNumber else { throw StorageError.unavailable }
            return count.intValue
        } catch let error as NSError
            where error.domain == NSCocoaErrorDomain &&
                (error.code == NSFileNoSuchFileError || error.code == NSFileReadNoSuchFileError) {
            return nil
        }
    }

    private func readRecord(_ file: URL, count: Int) throws -> Data {
        guard count >= envelopeOverhead, count <= maxBytes + envelopeOverhead else { throw StorageError.unavailable }
        let bytes = try Data(contentsOf: file)
        guard bytes.count == count, bytes.first == formatVersion else { throw StorageError.unavailable }
        return bytes
    }

    @objc public func read(_ call: CAPPluginCall) {
        Self.queue.async {
            do {
                let account = try self.account(call)
                let file = try self.file(account)
                guard let count = try self.size(file) else {
                    call.resolve(["value": NSNull()]); return
                }
                let record = try self.readRecord(file, count: count)
                let box = try AES.GCM.SealedBox(combined: Data(record.dropFirst()))
                let data = try AES.GCM.open(box, using: self.key(account, create: false), authenticating: self.aad(account))
                guard data.count <= self.maxBytes, let value = String(data: data, encoding: .utf8)
                else { throw StorageError.unavailable }
                call.resolve(["value": value])
            } catch { call.reject(self.failure) }
        }
    }

    @objc public func write(_ call: CAPPluginCall) {
        Self.queue.async {
            do {
                let account = try self.account(call)
                guard let value = call.getString("value"),
                      value.utf8.count <= self.maxBytes else { throw StorageError.unavailable }
                let file = try self.file(account)
                let existing = try self.size(file)
                let secret = try self.key(account, create: existing == nil)
                let box = try AES.GCM.seal(Data(value.utf8), using: secret, authenticating: self.aad(account))
                guard let combined = box.combined else { throw StorageError.unavailable }
                var record = Data([self.formatVersion])
                record.append(combined)
                try record.write(to: file, options: [.atomic, .completeFileProtection])
                // Reapply exclusion to the newly renamed file as well as its parent.
                var protectedFile = file
                var metadata = URLResourceValues()
                metadata.isExcludedFromBackup = true
                try protectedFile.setResourceValues(metadata)
                guard try protectedFile.resourceValues(forKeys: [.isExcludedFromBackupKey]).isExcludedFromBackup == true,
                      let count = try self.size(file),
                      try self.readRecord(file, count: count) == record else { throw StorageError.unavailable }
                let attrs = try FileManager.default.attributesOfItem(atPath: file.path)
                let protection = attrs[.protectionKey]
                guard (protection as? FileProtectionType) == .complete ||
                        (protection as? String) == FileProtectionType.complete.rawValue
                else { throw StorageError.unavailable }
                call.resolve()
            } catch { call.reject(self.failure) }
        }
    }

    @objc public func clear(_ call: CAPPluginCall) {
        Self.queue.async {
            do {
                let account = try self.account(call)
                // Delete the device-only key first: even if cleanup fails, old ciphertext cannot be decrypted.
                let status = SecItemDelete(self.query(account) as CFDictionary)
                guard status == errSecSuccess || status == errSecItemNotFound else { throw StorageError.unavailable }
                let file = try self.file(account)
                if try self.size(file) != nil { try FileManager.default.removeItem(at: file) }
                guard try self.size(file) == nil else { throw StorageError.unavailable }
                call.resolve()
            } catch { call.reject(self.failure) }
        }
    }
}
