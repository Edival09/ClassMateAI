import SwiftUI
import WebKit
import Speech
import AVFoundation

/// Dettatura: riconoscimento vocale di macOS (italiano, sul Mac, senza inviare l'audio altrove).
/// Parla con la pagina tramite __dettaturaStato(attiva), __dettatura(testo) e __dettaturaErrore(messaggio).
final class Dettatura: NSObject, WKScriptMessageHandler {
    private let engine = AVAudioEngine()
    private let recognizer = SFSpeechRecognizer(locale: Locale(identifier: "it-IT"))
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var task: SFSpeechRecognitionTask?
    private weak var web: WKWebView?
    private var attiva = false

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name == "dettatura" else { return }
        web = message.webView
        switch message.body as? String {
        case "start": if !attiva { chiediPermessi() }
        case "stop": ferma()
        default: break
        }
    }

    private func js(_ codice: String) { web?.evaluateJavaScript(codice, completionHandler: nil) }
    private func errore(_ testo: String) {
        let quotato = (try? String(data: JSONEncoder().encode(testo), encoding: .utf8)) ?? "\"errore\""
        js("window.__dettaturaErrore && window.__dettaturaErrore(\(quotato))")
        ferma()
    }

    private func chiediPermessi() {
        SFSpeechRecognizer.requestAuthorization { stato in
            DispatchQueue.main.async {
                guard stato == .authorized else {
                    self.errore("Permesso negato al riconoscimento vocale: Impostazioni di Sistema › Privacy e sicurezza › Riconoscimento vocale › attiva ClassMate.")
                    return
                }
                AVCaptureDevice.requestAccess(for: .audio) { ok in
                    DispatchQueue.main.async {
                        guard ok else {
                            self.errore("Permesso negato al microfono: Impostazioni di Sistema › Privacy e sicurezza › Microfono › attiva ClassMate.")
                            return
                        }
                        self.avvia()
                    }
                }
            }
        }
    }

    private func avvia() {
        guard let recognizer, recognizer.isAvailable else { return errore("Il riconoscimento vocale italiano non è disponibile in questo momento.") }
        let richiesta = SFSpeechAudioBufferRecognitionRequest()
        richiesta.shouldReportPartialResults = true
        if recognizer.supportsOnDeviceRecognition { richiesta.requiresOnDeviceRecognition = true }   // l'audio resta sul Mac
        request = richiesta

        let input = engine.inputNode
        let formato = input.outputFormat(forBus: 0)
        guard formato.sampleRate > 0 else { return errore("Nessun microfono disponibile.") }
        input.removeTap(onBus: 0)
        input.installTap(onBus: 0, bufferSize: 1024, format: formato) { buffer, _ in richiesta.append(buffer) }

        task = recognizer.recognitionTask(with: richiesta) { [weak self] risultato, errore in
            DispatchQueue.main.async {
                guard let self, self.attiva else { return }
                if let risultato {
                    let t = (try? String(data: JSONEncoder().encode(risultato.bestTranscription.formattedString), encoding: .utf8)) ?? "\"\""
                    self.js("window.__dettatura && window.__dettatura(\(t))")
                    if risultato.isFinal { self.ferma() }
                } else if errore != nil {
                    self.ferma()   // fine naturale (silenzio) o interruzione: la pagina tiene il testo gia' ricevuto
                }
            }
        }
        do {
            engine.prepare()
            try engine.start()
            attiva = true
            js("window.__dettaturaStato && window.__dettaturaStato(true)")
        } catch {
            errore("Impossibile avviare il microfono: \(error.localizedDescription)")
        }
    }

    func ferma() {
        let eraAttiva = attiva
        attiva = false
        if engine.isRunning { engine.stop() }
        engine.inputNode.removeTap(onBus: 0)
        request?.endAudio()
        task?.cancel()
        request = nil; task = nil
        if eraAttiva { js("window.__dettaturaStato && window.__dettaturaStato(false)") }
    }
}

/// Tema scelto in ClassMate (automatico/chiaro/scuro): lo applica anche alla finestra, cosi' il vetro di macOS
/// dietro la barra laterale ha la stessa luminosita' della pagina.
final class Aspetto: NSObject, WKScriptMessageHandler {
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name == "aspetto" else { return }
        switch message.body as? String {
        case "chiaro": NSApp.appearance = NSAppearance(named: .aqua)
        case "scuro": NSApp.appearance = NSAppearance(named: .darkAqua)
        default: NSApp.appearance = nil
        }
    }
}

/// Materiale traslucido di macOS dietro la pagina: si vede (sfocato) cio' che c'e' dietro la finestra.
struct VetroFinestra: NSViewRepresentable {
    func makeNSView(context: Context) -> NSVisualEffectView {
        let v = NSVisualEffectView()
        v.material = .sidebar
        v.blendingMode = .behindWindow
        v.state = .followsWindowActiveState
        return v
    }
    func updateNSView(_ nsView: NSVisualEffectView, context: Context) {}
}

struct WebView: NSViewRepresentable {
    let url: URL

    func makeCoordinator() -> Coordinator { Coordinator() }

    func makeNSView(context: Context) -> WKWebView {
        let cfg = WKWebViewConfiguration()
        cfg.userContentController.add(Dettatura(), name: "dettatura")
        cfg.userContentController.add(Aspetto(), name: "aspetto")
        // archivio normale: le preferenze della pagina (tema, durate del pomodoro) restano tra un avvio e l'altro.
        // La pagina non finisce in cache: il server risponde sempre con cache-control: no-store (il codice di accesso cambia a ogni avvio).
        cfg.websiteDataStore = .default()
        let web = WKWebView(frame: .zero, configuration: cfg)
        web.navigationDelegate = context.coordinator
        web.uiDelegate = context.coordinator
        web.underPageBackgroundColor = .clear
        web.setValue(false, forKey: "drawsBackground")   // pagina trasparente: sotto c'e' il vetro della finestra
        web.allowsBackForwardNavigationGestures = false
        web.load(URLRequest(url: url))
        DispatchQueue.main.async { ServerController.shared.webView = web }
        return web
    }

    func updateNSView(_ nsView: WKWebView, context: Context) {}

    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate {
        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                     decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            guard let u = action.request.url else { return decisionHandler(.cancel) }
            if u.host == "localhost" || u.scheme == "about" { return decisionHandler(.allow) }
            if u.scheme == "http" || u.scheme == "https" { NSWorkspace.shared.open(u) }   // link esterni nel browser
            decisionHandler(.cancel)
        }

        // Registrazione per la trascrizione Whisper: il microfono e' concesso solo alla pagina locale di ClassMate.
        func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo,
                     type: WKMediaCaptureType, decisionHandler: @escaping (WKPermissionDecision) -> Void) {
            decisionHandler(origin.host == "localhost" && type == .microphone ? .grant : .deny)
        }

        func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                     for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
            if let u = action.request.url { NSWorkspace.shared.open(u) }
            return nil
        }

        func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
            Task { @MainActor in
                let c = ServerController.shared
                if !(await c.isUp()) { c.state = .failed("Il server locale non risponde piu'.") }
            }
        }
    }
}
