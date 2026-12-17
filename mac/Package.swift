// swift-tools-version:6.0
import PackageDescription

let package = Package(
    name: "ClassMate",
    platforms: [.macOS(.v15)],
    products: [.executable(name: "ClassMate", targets: ["ClassMate"])],
    targets: [
        // Guscio nativo: una finestra con WKWebView che mostra l'interfaccia locale (src/web.mjs).
        // Modalità Swift 5: niente controllo di concorrenza rigido per un guscio così piccolo.
        .executableTarget(name: "ClassMate", swiftSettings: [.swiftLanguageMode(.v5)]),
    ]
)
