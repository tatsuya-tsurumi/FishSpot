import Foundation
import Security
import Darwin

let services = [
    "clientId": "FishSpot-Contact-Gmail-Client-Id",
    "clientSecret": "FishSpot-Contact-Gmail-Client-Secret",
    "refreshToken": "FishSpot-Contact-Gmail-Refresh-Token"
]

func keychainIdentity(_ service: String) -> [String: Any] {
    [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: service,
        kSecAttrAccount as String: "sololio.app@gmail.com",
        kSecAttrSynchronizable as String: false
    ]
}

func statusOf(_ service: String) -> OSStatus {
    SecItemCopyMatching(keychainIdentity(service) as CFDictionary, nil)
}

func renameService(_ from: String, _ to: String) -> OSStatus {
    SecItemUpdate(keychainIdentity(from) as CFDictionary, [kSecAttrService as String: to] as CFDictionary)
}

if CommandLine.arguments.dropFirst() == ["--archive-testing"] {
    let names = services.values.sorted()
    guard names.allSatisfy({ statusOf($0) == errSecSuccess }),
          names.allSatisfy({ statusOf($0 + "-Testing") == errSecItemNotFound }) else {
        fputs("退避元3件または退避先の空きを確認できません。\n", stderr)
        exit(1)
    }
    var renamed = [String]()
    for name in names {
        let status = renameService(name, name + "-Testing")
        guard status == errSecSuccess else {
            let rollback = renamed.reversed().map { renameService($0 + "-Testing", $0) }
            if rollback.contains(where: { $0 != errSecSuccess }) {
                fputs("退避の切り戻しを完了できません。通常名とTesting名を照合してください。\n", stderr)
            }
            fputs("キーチェーンの退避を完了できません（状態コード \(status)）。\n", stderr)
            exit(1)
        }
        renamed.append(name)
    }
    guard names.allSatisfy({ statusOf($0) == errSecItemNotFound && statusOf($0 + "-Testing") == errSecSuccess }) else {
        fputs("退避の最終状態を確認できません。通常名とTesting名を照合してください。\n", stderr)
        exit(1)
    }
    print("試験用の3項目をキーチェーン内で退避しました。")
    exit(0)
}
guard CommandLine.arguments.count == 1 else { exit(1) }

do {
    let data = FileHandle.standardInput.readDataToEndOfFile()
    let fields = try JSONDecoder().decode([String: String].self, from: data)
    guard fields.count == services.count,
          services.keys.allSatisfy({ fields[$0]?.isEmpty == false }) else {
        fputs("保存対象の形式を確認できません。\n", stderr)
        exit(1)
    }

    var created = [[String: Any]]()
    for (key, service) in services {
        let identity = keychainIdentity(service)
        var item = identity
        item[kSecValueData as String] = Data(fields[key]!.utf8)
        let status = SecItemAdd(item as CFDictionary, nil)
        guard status == errSecSuccess else {
            let removed = created.map { SecItemDelete($0 as CFDictionary) }.allSatisfy { $0 == errSecSuccess }
            if !removed { fputs("作成途中の項目をキーチェーンアクセスで確認してください。\n", stderr) }
            fputs("保存できませんでした。既存項目は上書きしません。\n", stderr)
            exit(1)
        }
        created.append(identity)
    }
    print("Gmail送信用の3項目をキーチェーンに保存しました。")
} catch {
    fputs("キーチェーンに保存できませんでした。\n", stderr)
    exit(1)
}
