// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import Foundation

/// The same rules as Desktop's inline visualization (`visualizeSandbox.ts`) and Android's: a page
/// that may run scripts and load libraries from a few CDNs but has no other network, whose height
/// follows its content between `minHeight` and `maxHeight`, and that reaches the app only through
/// its bridge.
enum Visualize {
    static let languages: Set<String> = ["nuphos-visualize", "visualize"]
    static let htmlMax = 300_000
    static let promptMax = 4000
    static let linkMax = 2048
    static let minHeight = 48.0
    static let maxHeight = 900.0

    private static let cdns = "https://cdn.jsdelivr.net https://unpkg.com https://cdnjs.cloudflare.com"
    static let csp = [
        "default-src 'none'",
        "script-src 'unsafe-inline' 'unsafe-eval' \(cdns)",
        "style-src 'unsafe-inline' \(cdns)",
        "font-src data: \(cdns)",
        "img-src data: blob:",
        "media-src data: blob:",
        "connect-src 'none'",
        "worker-src blob:",
        "frame-src 'none'",
        "object-src 'none'",
        "form-action 'none'",
        "base-uri 'none'",
        // A javascript: URL would run in a new frame before anything else; the default policy refuses it.
        "require-trusted-types-for 'script'",
    ].joined(separator: "; ")

    /// Whether a code fence is run as a page: its language, and a document the renderer will take.
    static func runs(language: String?, code: String) -> Bool {
        guard let language = language?.trimmingCharacters(in: .whitespaces).split(separator: " ").first?.lowercased() else { return false }
        return languages.contains(language)
            && !code.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            && code.count <= htmlMax
    }

    static func clampHeight(_ height: Double) -> Double { height.isFinite ? min(max(height, minHeight), maxHeight) : minHeight }

    /// A prompt the page may put in the composer: trimmed, 1 to `promptMax` characters.
    static func acceptPrompt(_ text: String?) -> String? {
        guard let text = text?.trimmingCharacters(in: .whitespacesAndNewlines), !text.isEmpty, text.count <= promptMax else { return nil }
        return text
    }

    /// A link the page may hand the app to open.
    static func acceptLink(_ url: String?) -> URL? {
        guard let url, url.count <= linkMax, let match = url.range(of: "^(https?://|mailto:)", options: [.regularExpression, .caseInsensitive]),
              match.lowerBound == url.startIndex else { return nil }
        return URL(string: url)
    }

    private static let cssName = try! NSRegularExpression(pattern: #"^--[\w-]+$"#)

    private static func cssVars(_ vars: [String: String]) -> String {
        vars.sorted { $0.key < $1.key }
            .filter { name, value in
                cssName.firstMatch(in: name, range: NSRange(name.startIndex..., in: name)) != nil
                    && !value.contains { ";{}<>".contains($0) }
            }
            .map { "\($0.key):\($0.value)" }
            .joined(separator: ";")
    }

    // :where() keeps these at zero specificity, so the page's own rules win.
    private static func themeStyle(dark: Bool, vars: [String: String]) -> String {
        "<style>:root{color-scheme:\(dark ? "dark" : "light");overflow-y:hidden;\(cssVars(vars))}"
            + ":where(body){margin:0;padding:4px 2px;background:transparent;color:var(--nuphos-text);font:14px/1.55 var(--nuphos-font)}"
            + ":where(button,input,select,textarea){font:inherit;color:inherit}"
            + ":where(.nx-card){background:var(--nuphos-surface);border:1px solid var(--nuphos-border);border-radius:var(--nuphos-radius);padding:12px 14px}"
            + ":where(.nx-btn){cursor:pointer;border:1px solid var(--nuphos-border);background:var(--nuphos-surface);border-radius:8px;padding:5px 10px}"
            + ":where(.nx-btn.primary){background:var(--nuphos-accent);color:var(--nuphos-accent-text);border-color:transparent}"
            + ":where(.nx-muted){color:var(--nuphos-text-secondary)}</style>"
    }

    /// Whether this system refuses a `javascript:` frame (Trusted Types, iOS 26 and later).
    static var framesAreHeld: Bool {
        if #available(iOS 26, macOS 26, *) { return true }
        return false
    }

    /// Passes the page's own HTML, scripts and script URLs through; refuses a `javascript:` URL.
    static let trustedTypesDefault = "try{trustedTypes.createPolicy('default',{createHTML:function(s){return s},"
        + "createScriptURL:function(s){return s},createScript:function(s,type,sink){return /^Location/.test(String(sink))?null:s}})}catch(e){}"

    /// Takes WebRTC, which no policy covers, from a frame before its script runs; a user script in every frame.
    static let noWebRTC = "(function(){['RTCPeerConnection','webkitRTCPeerConnection','RTCDataChannel']"
        + ".forEach(function(k){try{delete window[k];Object.defineProperty(window,k,{value:undefined,configurable:false,writable:false})}catch(e){}})})();"

    // ES5, like the Desktop bridge. NuphosBridge is the native side: height, prompt and open.
    static let sandboxFrameGuard = """
    (function(){
    var uncurry=Function.prototype.bind.bind(Function.prototype.call),gop=Object.getOwnPropertyDescriptor,Watch=MutationObserver;
    function get(proto,name){return uncurry(gop(proto,name).get)}
    function fn(proto,name){return uncurry(proto[name])}
    var added=get(MutationRecord.prototype,'addedNodes'),nodeType=get(Node.prototype,'nodeType'),tag=get(Element.prototype,'tagName'),
    count=get(NodeList.prototype,'length'),remove=fn(Element.prototype,'remove'),find=fn(Element.prototype,'querySelectorAll'),
    observe=fn(Watch.prototype,'observe'),attach=fn(Element.prototype,'attachShadow');
    var FRAMES='iframe,frame,object,embed,fencedframe',deep={childList:true,subtree:true};
    function strip(node){
    if(nodeType(node)!==1)return;var t=tag(node);
    if(t==='IFRAME'||t==='FRAME'||t==='OBJECT'||t==='EMBED'||t==='FENCEDFRAME'){remove(node);return}
    var found=find(node,FRAMES);for(var i=0,n=count(found);i<n;i++)remove(found[i])}
    var watch=new Watch(function(records){for(var i=0;i<records.length;i++){var nodes=added(records[i]);for(var j=0,n=count(nodes);j<n;j++)strip(nodes[j])}});
    observe(watch,document,deep);
    Element.prototype.attachShadow=function(init){var root=attach(this,init);observe(watch,root,deep);return root};
    delete Element.prototype.setHTMLUnsafe;delete ShadowRoot.prototype.setHTMLUnsafe;delete Document.parseHTMLUnsafe;
    Document.prototype.write=Document.prototype.writeln=function(){};
    })();
    """

    private static let bridge = """
    \(trustedTypesDefault)\(sandboxFrameGuard)
    (function(){
    var post=function(t,v){window.webkit.messageHandlers.nuphos.postMessage({t:t,v:v})};
    var NuphosBridge={height:function(h){post('h',h)},prompt:function(s){post('p',s)},open:function(u){post('o',u)}};
    var max=\(promptMax),listeners=[];
    ['RTCPeerConnection','webkitRTCPeerConnection','RTCDataChannel'].forEach(function(k){try{delete window[k];window[k]=undefined}catch(e){}});
    function prompt(type,text){
    if(typeof text!=='string')return false;text=text.trim();
    if(!text||text.length>max){console.warn('nuphos.'+type+'Prompt: text must be 1-'+max+' characters');return false}
    var ua=navigator.userActivation;if(ua&&!ua.isActive){console.warn('nuphos.'+type+'Prompt only works from a click');return false}
    NuphosBridge.prompt(text);return true}
    var api={theme:'__THEME__',
    sendPrompt:function(t){return prompt('send',t)},
    insertPrompt:function(t){return prompt('insert',t)},
    onThemeChange:function(cb){if(typeof cb==='function')listeners.push(cb)}};
    window.nuphos=api;
    window.openai={sendFollowUpMessage:function(a){return api.sendPrompt(a&&a.prompt)}};
    document.addEventListener('click',function(e){
    var t=e.target&&e.target.closest?e.target:null;if(!t)return;
    var el=t.closest('[data-nuphos-send],[data-nuphos-insert]');
    if(el){e.preventDefault();var s=el.getAttribute('data-nuphos-send');
    if(s!==null)api.sendPrompt(s);else api.insertPrompt(el.getAttribute('data-nuphos-insert'));return}
    var a=t.closest('a[href]');if(!a)return;e.preventDefault();var h=a.getAttribute('href')||'';
    if(h.charAt(0)==='#'){var to=document.getElementById(h.slice(1));if(to)to.scrollIntoView();return}
    var ua2=navigator.userActivation;
    if(/^(https?:|mailto:)/i.test(a.href)&&a.href.length<=\(linkMax)&&(!ua2||ua2.isActive))NuphosBridge.open(a.href)});
    window.__nuphosTheme=function(d){
    if(!d||!d.vars)return;var root=document.documentElement;root.setAttribute('data-theme',d.theme);root.style.colorScheme=d.theme;
    for(var k in d.vars)if(/^--[\\w-]+$/.test(k))root.style.setProperty(k,String(d.vars[k]));
    api.theme=d.theme;for(var i=0;i<listeners.length;i++){try{listeners[i](d.theme)}catch(err){}}};
    var last=-1,root=document.documentElement;
    function bodyBottom(){var b=document.body;if(!b)return 0;
    return b.getBoundingClientRect().top+window.scrollY+b.scrollHeight+(parseFloat(getComputedStyle(b).marginBottom)||0)}
    function size(){var h=Math.ceil(Math.max(root.getBoundingClientRect().height,bodyBottom()));
    root.style.overflowY=h>\(Int(maxHeight))?'auto':'hidden';
    if(h!==last){last=h;NuphosBridge.height(h)}}
    try{var ro=new ResizeObserver(size);ro.observe(root);if(document.body)ro.observe(document.body)}catch(e){}
    window.addEventListener('load',size);
    root.setAttribute('data-theme',api.theme);
    })();
    """

    /// The page's document: our head (CSP, theme, bridge) always comes first, then the page as the body's
    /// content. The parser merges a page's own doctype, html and head tags, so nothing the page writes
    /// can come before the CSP.
    static func document(_ html: String, dark: Bool) -> String {
        "<!doctype html><html><head>"
            + "<meta http-equiv=\"x-dns-prefetch-control\" content=\"off\">"
            + "<meta http-equiv=\"Content-Security-Policy\" content=\"\(csp)\">"
            + "<meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">"
            + themeStyle(dark: dark, vars: vars(dark: dark))
            + "<script>\(bridge.replacingOccurrences(of: "__THEME__", with: dark ? "dark" : "light"))</script></head>"
            + stripResourceHints(html)
    }

    private static let linkTag = try! NSRegularExpression(pattern: #"<link(?=[\s/>])(?:"[^"]*"|'[^']*'|[^>"'])*+>"#, options: .caseInsensitive)
    private static let attribute = try! NSRegularExpression(pattern: #"([^\s="'<>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?"#)
    private static let hints: Set<String> = ["dns-prefetch", "preconnect", "prefetch", "prerender", "preload", "modulepreload"]

    static func stripResourceHints(_ source: String) -> String {
        let html = source.replacingOccurrences(of: #"(?<![\w-])shadowrootmode(?=\s*=)"#, with: "data-removed-shadowrootmode", options: [.regularExpression, .caseInsensitive])
        let result = NSMutableString(string: html)
        for link in linkTag.matches(in: html, range: NSRange(html.startIndex..., in: html)).reversed() {
            guard let range = Range(link.range, in: html) else { continue }
            let tag = String(html[range].dropFirst(5))
            let rel = attribute.matches(in: tag, range: NSRange(tag.startIndex..., in: tag)).first { match in
                Range(match.range(at: 1), in: tag).map { tag[$0].lowercased() } == "rel"
            }
            guard let rel, let value = (2...4).compactMap({ Range(rel.range(at: $0), in: tag) }).first,
                  tag[value].lowercased().split(whereSeparator: \.isWhitespace).contains(where: { hints.contains(String($0)) })
            else { continue }
            result.deleteCharacters(in: link.range)
        }
        return result as String
    }

    /// What the running page is told when the app's theme changes.
    static func themeMessage(dark: Bool) -> String {
        let object: [String: Any] = ["theme": dark ? "dark" : "light", "vars": vars(dark: dark)]
        let data = try? JSONSerialization.data(withJSONObject: object, options: [.sortedKeys])
        return data.flatMap { String(data: $0, encoding: .utf8) } ?? "{}"
    }

    private static let series: [Bool: [String]] = [
        false: ["#2563eb", "#ea580c", "#059669", "#9333ea", "#dc2626", "#0891b2"],
        true: ["#60a5fa", "#fb923c", "#34d399", "#c084fc", "#f87171", "#22d3ee"],
    ]

    /// The app's palette (`Theme`) as the variables Desktop gives a page.
    static func vars(dark: Bool) -> [String: String] {
        var vars: [String: String] = [
            "--nuphos-font": "-apple-system, BlinkMacSystemFont, system-ui, sans-serif",
            "--nuphos-mono": "ui-monospace, 'SF Mono', Menlo, monospace",
            "--nuphos-radius": "10px",
            "--nuphos-text": dark ? "#F2F0EC" : "#242424",
            "--nuphos-text-secondary": dark ? "#B8B4AD" : "#494B4E",
            "--nuphos-text-tertiary": dark ? "#A09C95" : "#5E6064",
            "--nuphos-surface": dark ? "#272624" : "#EEEFF1",
            "--nuphos-subtle": dark ? "#1A1917" : "#FFFFFF",
            "--nuphos-accent": dark ? "#F2F0EC" : "#242424",
            "--nuphos-accent-text": dark ? "#141312" : "#F4F5F6",
            "--nuphos-success": dark ? "#5FB57E" : "#2B7346",
            "--nuphos-error": dark ? "#F47A3F" : "#B83A0A",
            "--nuphos-border": dark ? "#3A3835" : "#DDDAD4",
        ]
        for (i, color) in series[dark]!.enumerated() { vars["--nuphos-series-\(i + 1)"] = color }
        return vars
    }
}

/// A page's prompt or link counts only if a real tap on it came just before: within `window`
/// milliseconds, and at least `gap` since the last action it was allowed.
struct TapGate {
    private let now: () -> Int
    private let window: Int
    private let gap: Int
    private var tappedAt: Int?
    private var actedAt: Int?

    init(now: @escaping () -> Int, window: Int = 1500, gap: Int = 800) {
        self.now = now
        self.window = window
        self.gap = gap
    }

    mutating func tap() { tappedAt = now() }

    /// Spends the tap either way; true only if it was fresh and the last action was long enough ago.
    mutating func take() -> Bool {
        let at = now()
        let tapped = tappedAt
        tappedAt = nil
        guard let tapped, at - tapped <= window else { return false }
        if let actedAt, at - actedAt < gap { return false }
        actedAt = at
        return true
    }
}
