import AppKit
import ObjectiveC
import WebKit

struct Order: Decodable {
  let id: Int
  let what: String
  var text: String?
  var points: [[Double]]?
}

nonisolated(unsafe) var held = 0

extension NSEvent {
  @objc class func heldByTest() -> Int { held }
}

func useOwnMouse() {
  guard let real = class_getClassMethod(NSEvent.self, #selector(getter: NSEvent.pressedMouseButtons)), let own = class_getClassMethod(NSEvent.self, #selector(NSEvent.heldByTest)) else { return }
  method_exchangeImplementations(real, own)
}

final class Window: NSWindow {
  override var canBecomeKey: Bool { true }
  override var canBecomeMain: Bool { true }
}

@MainActor final class Browser: NSObject, WKScriptMessageHandler {
  let world = WKContentWorld.world(name: "test")
  let web: WKWebView
  let window: Window
  var inside: WKFrameInfo?

  init(width: Double, height: Double) {
    let config = WKWebViewConfiguration()
    config.websiteDataStore = .nonPersistent()
    let size = NSSize(width: width, height: height)
    web = WKWebView(frame: NSRect(origin: .zero, size: size), configuration: config)
    window = Window(contentRect: NSRect(origin: .zero, size: size), styleMask: [.borderless], backing: .buffered, defer: false)
    super.init()
    config.userContentController.add(self, contentWorld: world, name: "here")
    config.userContentController.addUserScript(WKUserScript(source: "webkit.messageHandlers.here.postMessage(0)", injectionTime: .atDocumentStart, forMainFrameOnly: false, in: world))
    web.setValue(false, forKey: "windowOcclusionDetectionEnabled")
    window.alphaValue = 0.02
    window.ignoresMouseEvents = true
    window.contentView = web
    place(size)
    window.orderFrontRegardless()
    window.makeFirstResponder(web)
  }

  func place(_ size: NSSize) {
    let screen = NSScreen.main?.frame ?? .zero
    window.setFrame(NSRect(origin: NSPoint(x: screen.maxX - 2, y: screen.minY - size.height + 2), size: size), display: true)
  }

  func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
    if message.frameInfo.isMainFrame { inside = nil } else { inside = message.frameInfo }
  }

  func mouse(_ type: NSEvent.EventType, _ point: [Double]) {
    let at = NSPoint(x: point[0], y: web.frame.height - point[1])
    guard let e = NSEvent.mouseEvent(with: type, location: at, modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber, context: nil, eventNumber: 0, clickCount: type == .mouseMoved ? 0 : 1, pressure: type == .leftMouseDown || type == .leftMouseDragged ? 1 : 0) else { return }
    held = type == .leftMouseDown || type == .leftMouseDragged ? 1 : 0
    switch type {
    case .leftMouseDown: web.mouseDown(with: e)
    case .leftMouseUp: web.mouseUp(with: e)
    case .leftMouseDragged: web.mouseDragged(with: e)
    default: web.mouseMoved(with: e)
    }
  }

  func pause(_ ms: Int) async { try? await Task.sleep(for: .milliseconds(ms)) }

  func call(_ body: String, in frame: WKFrameInfo?) async throws -> Any? {
    typealias Call = @convention(c) (WKWebView, Selector, NSString, NSDictionary, WKFrameInfo?, WKContentWorld, Bool, @escaping @convention(block) (Any?, (any Error)?) -> Void) -> Void
    let withoutPress = NSSelectorFromString("_callAsyncJavaScript:arguments:inFrame:inContentWorld:withUserGesture:completionHandler:")
    guard let found = web.method(for: withoutPress), web.responds(to: withoutPress) else { throw NSError(domain: "this WebKit runs a script only as a press", code: 1) }
    let run = unsafeBitCast(found, to: Call.self)
    return try await withCheckedThrowingContinuation { done in
      run(web, withoutPress, body as NSString, [:], frame, .page, false) { value, wrong in
        if let wrong { done.resume(throwing: wrong) } else { done.resume(returning: value as? String) }
      }
    }
  }

  func evaluate(_ code: String, in frame: WKFrameInfo?) async throws -> Any? {
    do {
      return try await call("const __said = await (\(code)\n); return __said === undefined ? null : JSON.stringify(__said)", in: frame)
    } catch where message(error).hasPrefix("SyntaxError") {
      _ = try await call("\(code)\n; return null", in: frame)
      return nil
    }
  }

  func follow(_ order: Order) async throws -> Any? {
    let points = order.points ?? []
    switch order.what {
    case "go":
      inside = nil
      if let url = URL(string: order.text ?? "") { web.load(URLRequest(url: url)) }
    case "run": return try await evaluate(order.text ?? "", in: nil)
    case "inside":
      for _ in 0..<100 where inside == nil { await pause(50) }
      guard let frame = inside else { throw NSError(domain: "there is no frame on this page", code: 1) }
      return try await evaluate(order.text ?? "", in: frame)
    case "resize": place(NSSize(width: points[0][0], height: points[0][1]))
    case "press":
      for type in [NSEvent.EventType.mouseMoved, .leftMouseDown, .leftMouseUp] {
        mouse(type, points[0])
        await pause(30)
      }
    case "drag":
      mouse(.mouseMoved, points[0])
      mouse(.leftMouseDown, points[0])
      for point in points.dropFirst() {
        await pause(16)
        mouse(.leftMouseDragged, point)
      }
      await pause(16)
      mouse(.leftMouseUp, points[points.count - 1])
      await pause(30)
    case "picture":
      let image = try await web.takeSnapshot(configuration: nil)
      if let tiff = image.tiffRepresentation, let png = NSBitmapImageRep(data: tiff)?.representation(using: .png, properties: [:]) { try png.write(to: URL(fileURLWithPath: order.text ?? "")) }
    default: throw NSError(domain: "unknown order \(order.what)", code: 1)
    }
    return nil
  }
}

func message(_ error: any Error) -> String {
  let e = error as NSError
  return e.userInfo["WKJavaScriptExceptionMessage"] as? String ?? "\(e.domain): \(e.localizedDescription)"
}

func answer(_ id: Int, _ value: Any?, _ wrong: String?) {
  var said: [String: Any] = ["id": id]
  if let wrong { said["wrong"] = wrong } else if let value { said["value"] = value }
  let data = JSONSerialization.isValidJSONObject(said) ? try? JSONSerialization.data(withJSONObject: said) : nil
  FileHandle.standardOutput.write((data ?? Data("{\"id\":\(id),\"wrong\":\"a value that is not JSON\"}".utf8)) + Data("\n".utf8))
}

let app = NSApplication.shared
app.setActivationPolicy(.prohibited)
useOwnMouse()
let reading = Task { @MainActor in
  let browser = Browser(width: Double(CommandLine.arguments[1]) ?? 1280, height: Double(CommandLine.arguments[2]) ?? 800)
  for try await line in FileHandle.standardInput.bytes.lines {
    let order = try JSONDecoder().decode(Order.self, from: Data(line.utf8))
    Task { @MainActor in
      do { answer(order.id, try await browser.follow(order), nil) } catch { answer(order.id, nil, message(error)) }
    }
  }
  exit(0)
}
app.run()
