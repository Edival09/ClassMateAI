import SwiftUI
import AppKit

/// La finestra principale: la X rossa (e ⌘W) la nascondono soltanto, cosi' l'app resta aperta e la pagina
/// (timer Pomodoro compreso) non si ricarica. Si esce con ⌘Q, "Esci" o dal Dock.
@MainActor
final class FinestraPrincipale: NSObject {
    static let shared = FinestraPrincipale()
    weak var finestra: NSWindow?

    func aggancia(_ w: NSWindow) {
        finestra = w
        if let b = w.standardWindowButton(.closeButton) {
            b.target = self
            b.action = #selector(nascondi)
        }
    }
    @objc func nascondi() { finestra?.orderOut(nil) }
    func mostra() {
        guard let w = finestra else { return }
        if w.isMiniaturized { w.deminiaturize(nil) }
        w.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }
}

/// Invisibile: serve solo a prendere la finestra che contiene la vista.
struct AgganciaFinestra: NSViewRepresentable {
    final class V: NSView {
        override func viewDidMoveToWindow() {
            super.viewDidMoveToWindow()
            guard let w = window else { return }
            MainActor.assumeIsolated { FinestraPrincipale.shared.aggancia(w) }
        }
    }
    func makeNSView(context: Context) -> V { V() }
    func updateNSView(_ nsView: V, context: Context) {}
}

final class AppDelegate: NSObject, NSApplicationDelegate {
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { false }
    /// Clic sull'icona nel Dock con la finestra nascosta: la rimette in primo piano.
    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        if flag { return true }
        MainActor.assumeIsolated { FinestraPrincipale.shared.mostra() }
        return false
    }
    func applicationWillTerminate(_ notification: Notification) {
        MainActor.assumeIsolated { ServerController.shared.stopIfOwned() }
    }
}

/// Fascia in alto che permette di spostare la finestra (la barra del titolo e' nascosta); doppio clic: ingrandisce.
struct DragStrip: NSViewRepresentable {
    final class Strip: NSView {
        override var mouseDownCanMoveWindow: Bool { true }
        override func mouseDown(with event: NSEvent) {
            if event.clickCount == 2 { window?.zoom(nil) } else { window?.performDrag(with: event) }
        }
    }
    func makeNSView(context: Context) -> Strip { Strip() }
    func updateNSView(_ nsView: Strip, context: Context) {}
}

struct ContentView: View {
    @ObservedObject var server: ServerController

    var body: some View {
        switch server.state {
        case .starting:
            VStack(spacing: 12) {
                ProgressView()
                Text("Avvio di ClassMate…").foregroundStyle(.secondary)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        case .ready:
            ZStack(alignment: .top) {
                VetroFinestra()
                WebView(url: server.url)
                DragStrip().frame(height: 22)
            }
            .ignoresSafeArea()
        case .failed(let message):
            VStack(spacing: 14) {
                Text("Non riesco ad avviare ClassMate").font(.headline)
                Text(message).foregroundStyle(.secondary).multilineTextAlignment(.center).frame(maxWidth: 420)
                Button("Riprova") { server.retry() }.keyboardShortcut(.defaultAction)
            }
            .padding(30)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
    }
}

@main
struct ClassMateApp: App {
    @NSApplicationDelegateAdaptor(AppDelegate.self) private var delegate
    @StateObject private var server = ServerController.shared

    var body: some Scene {
        Window("ClassMate", id: "main") {
            ContentView(server: server)
                .frame(minWidth: 420, minHeight: 600)
                .background(AgganciaFinestra())
        }
        .windowStyle(.hiddenTitleBar)
        .defaultSize(width: 1280, height: 820)
        .commands {
            CommandGroup(replacing: .saveItem) {
                Button("Chiudi finestra") { FinestraPrincipale.shared.nascondi() }.keyboardShortcut("w")
            }
            CommandGroup(after: .toolbar) {
                Button("Ricarica") { server.reload() }.keyboardShortcut("r")
            }
        }
    }
}
