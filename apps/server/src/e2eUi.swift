import AppKit
import ApplicationServices
import Vision
// ui ax <pid> <regex> | ui ocr <png> <regex>: one line per hit: role|name|x|y|w|h
let a = CommandLine.arguments
func hit(_ s: String, _ re: String) -> Bool { s.range(of: re, options: .regularExpression) != nil }
if a[1] == "ax" {
  if !AXIsProcessTrusted() { print("untrusted"); exit(2) }
  let app = AXUIElementCreateApplication(pid_t(a[2])!)
  AXUIElementSetMessagingTimeout(app, 5)
  func get(_ e: AXUIElement, _ k: String) -> AnyObject? { var v: AnyObject?; return AXUIElementCopyAttributeValue(e, k as CFString, &v) == .success ? v : nil }
  var n = 0
  func walk(_ e: AXUIElement, _ d: Int) {
    n += 1; if n > 12000 || d > 90 { return }
    let role = get(e, "AXRole") as? String ?? ""
    if role == "AXMenuBar" { return }
    let name = [get(e, "AXTitle") as? String, get(e, "AXDescription") as? String].compactMap { $0 }.first { !$0.isEmpty } ?? (role == "AXStaticText" ? (get(e, "AXValue") as? String ?? "") : "")
    let kids = get(e, "AXChildren") as? [AXUIElement] ?? []
    var label = name
    if label.isEmpty && (role == "AXMenuItem" || role == "AXButton" || role == "AXPopUpButton") { label = kids.compactMap { get($0, "AXValue") as? String ?? get($0, "AXTitle") as? String }.joined(separator: " ") }
    if !label.isEmpty && hit(label, a[3]) {
      var p = CGPoint.zero, s = CGSize.zero
      if let v = get(e, "AXPosition") { AXValueGetValue(v as! AXValue, .cgPoint, &p) }
      if let v = get(e, "AXSize") { AXValueGetValue(v as! AXValue, .cgSize, &s) }
      if s.width > 1 && s.height > 1 { print("\(role)|\(label.replacingOccurrences(of: "\n", with: " ").prefix(120))|\(Int(p.x))|\(Int(p.y))|\(Int(s.width))|\(Int(s.height))") }
    }
    for k in kids { walk(k, d + 1) }
  }
  for w in (get(app, "AXWindows") as? [AXUIElement] ?? []) { walk(w, 0) }
  FileHandle.standardError.write("walked \(n)\n".data(using: .utf8)!)
} else {
  let img = NSImage(contentsOfFile: a[2])!.cgImage(forProposedRect: nil, context: nil, hints: nil)!
  let k = CGDisplayBounds(CGMainDisplayID()).width / CGFloat(img.width), H = CGFloat(img.height), W = CGFloat(img.width)
  let r = VNRecognizeTextRequest(); r.recognitionLevel = .accurate; r.usesLanguageCorrection = false
  try! VNImageRequestHandler(cgImage: img).perform([r])
  for o in r.results ?? [] { let t = o.topCandidates(1)[0].string; if hit(t, a[3]) { let b = o.boundingBox; print("text|\(t.prefix(120))|\(Int(b.minX * W * k))|\(Int((1 - b.maxY) * H * k))|\(Int(b.width * W * k))|\(Int(b.height * H * k))") } }
}
