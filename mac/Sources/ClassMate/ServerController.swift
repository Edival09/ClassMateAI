import Foundation
import AppKit
import WebKit

/// Avvia (o riusa) il server locale `src/web.mjs` e lo chiude all'uscita se l'ha avviato questa app.
@MainActor
final class ServerController: ObservableObject {
    static let shared = ServerController()

    enum State: Equatable { case starting, ready, failed(String) }
    @Published var state: State = .starting

    let port: Int = Int(ProcessInfo.processInfo.environment["CLASSMATE_PORT"] ?? "") ?? 4747
    var url: URL { URL(string: "http://localhost:\(port)/")! }
    weak var webView: WKWebView?

    private var process: Process?   // solo se l'abbiamo avviato noi
    /// Dentro l'app impacchettata il codice sta in Resources/app e Node in Resources/bin; in sviluppo si usa ~/Developer/ClassMateAI.
    private let resources: URL? = {
        let r = Bundle.main.resourceURL?.appendingPathComponent("app/src/web.mjs")
        if let r, FileManager.default.fileExists(atPath: r.path) { return Bundle.main.resourceURL }
        return nil
    }()
    private lazy var projectDir: URL = {
        if let p = ProcessInfo.processInfo.environment["CLASSMATE_DIR"] { return URL(fileURLWithPath: p) }
        if let resources { return resources.appendingPathComponent("app") }
        return FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Developer/ClassMateAI")
    }()

    private init() { Task { await start() } }

    func isUp() async -> Bool {
        var req = URLRequest(url: url)
        req.timeoutInterval = 1.2
        req.cachePolicy = .reloadIgnoringLocalCacheData
        guard let (_, resp) = try? await URLSession.shared.data(for: req) else { return false }
        return (resp as? HTTPURLResponse)?.statusCode == 200
    }

    func start() async {
        state = .starting
        if await isUp() { state = .ready; return }   // gia' avviato (es. da `classmate-app`)

        let bundled = resources?.appendingPathComponent("bin/node").path
        let node = ([bundled].compactMap { $0 } + ["/usr/local/bin/node", "/opt/homebrew/bin/node"]).first { FileManager.default.isExecutableFile(atPath: $0) }
        let script = projectDir.appendingPathComponent("src/web.mjs")
        guard let node else { state = .failed("Node.js non trovato (né nell'app né in /usr/local/bin o /opt/homebrew/bin)."); return }
        guard FileManager.default.fileExists(atPath: script.path) else {
            state = .failed("Non trovo il progetto in \(projectDir.path). Imposta CLASSMATE_DIR."); return
        }

        let logDir = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent(".classmate-ai")
        try? FileManager.default.createDirectory(at: logDir, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
        let logURL = logDir.appendingPathComponent("web.log")
        FileManager.default.createFile(atPath: logURL.path, contents: nil)
        let log = try? FileHandle(forWritingTo: logURL)

        let p = Process()
        p.executableURL = URL(fileURLWithPath: node)
        p.arguments = [script.path]
        p.currentDirectoryURL = projectDir
        var env = ProcessInfo.processInfo.environment
        if let resources { env["CLASSMATE_RES"] = resources.path }   // Node, pdftesto e whisper inclusi nell'app
        p.environment = env
        p.standardOutput = log ?? FileHandle.nullDevice
        p.standardError = log ?? FileHandle.nullDevice
        do { try p.run() } catch { state = .failed("Impossibile avviare il server: \(error.localizedDescription)"); return }
        process = p

        for _ in 0..<50 {                      // fino a ~15 s
            if await isUp() { state = .ready; return }
            if !p.isRunning { state = .failed("Il server si e' fermato subito. Dettagli in ~/.classmate-ai/web.log"); return }
            try? await Task.sleep(nanoseconds: 300_000_000)
        }
        state = .failed("Il server non risponde. Dettagli in ~/.classmate-ai/web.log")
    }

    func retry() { stopIfOwned(); Task { await start() } }
    func reload() { webView?.reload() }

    /// Ferma SOLO il processo avviato da questa app (per PID, mai per nome).
    func stopIfOwned() {
        if let p = process, p.isRunning { p.terminate() }
        process = nil
    }
}
