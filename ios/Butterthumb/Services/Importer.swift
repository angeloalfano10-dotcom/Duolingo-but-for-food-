import Foundation

/// Gets a recipe out of a link. Most recipe sites describe their recipe in a hidden standard format, so that is read first.
nonisolated enum Importer {
    enum Problem: LocalizedError {
        case badLink, noAnswer, noRecipe
        var errorDescription: String? {
            switch self {
            case .badLink: "That isn't a web link. Copy it again from the app or browser."
            case .noAnswer: "That page didn't open. Check your connection and try again."
            case .noRecipe: "There's no written recipe on that page. Paste the caption instead."
            }
        }
    }

    static func url(from text: String) -> URL? {
        let t = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !t.isEmpty, !t.contains(" ") else { return nil }
        guard let u = URL(string: t.contains("://") ? t : "https://" + t), let scheme = u.scheme?.lowercased(), ["http", "https"].contains(scheme),
              let host = u.host(), host.contains(".") else { return nil }
        var parts = URLComponents(url: u, resolvingAgainstBaseURL: false)
        parts?.scheme = "https"
        return parts?.url
    }

    static func recipe(at url: URL) async throws -> DraftRecipe {
        var request = URLRequest(url: url, timeoutInterval: 20)
        request.setValue("Mozilla/5.0 (iPhone; CPU iPhone OS 27_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.0 Mobile/15E148 Safari/604.1", forHTTPHeaderField: "User-Agent")
        guard let (data, response) = try? await URLSession.shared.data(for: request),
              (response as? HTTPURLResponse).map({ 200..<300 ~= $0.statusCode }) ?? false, data.count < 12_000_000 else { throw Problem.noAnswer }
        let html = String(decoding: data, as: UTF8.self)
        let host = (url.host() ?? "").replacingOccurrences(of: "www.", with: "")

        var draft: DraftRecipe
        var picture: String?
        if let hit = structured(in: html) {
            draft = hit.draft; picture = hit.image
        } else {
            let words = caption(in: html)
            guard words.count > 60 else { throw Problem.noRecipe }
            do { draft = try await Intelligence.recipe(from: words) } catch Intelligence.Problem.nothingFound { throw Problem.noRecipe }
        }
        draft.link = url
        draft.source = "From " + host
        if let p = picture ?? meta("og:image", in: html), let u = URL(string: p, relativeTo: url), u.scheme == "https",
           let (image, r) = try? await URLSession.shared.data(from: u), (r.mimeType ?? "").hasPrefix("image/"), image.count < 15_000_000 {
            draft.photo = Pictures.shrink(image)
        }
        return draft
    }

    // MARK: Standard recipe data

    static func structured(in html: String) -> (draft: DraftRecipe, image: String?)? {
        for block in html.matches(of: /<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/.ignoresCase()) {
            guard let data = String(block.1).data(using: .utf8), let json = try? JSONSerialization.jsonObject(with: data, options: [.fragmentsAllowed]),
                  let r = find(json) else { continue }
            let ingredients = (r["recipeIngredient"] as? [String] ?? r["ingredients"] as? [String] ?? []).map(clean)
            let steps = steps(r["recipeInstructions"])
            guard !ingredients.isEmpty else { continue }
            let minutes = ["totalTime", "cookTime"].compactMap { (r[$0] as? String).flatMap(Engine.duration) }.first ?? 0
            let draft = Intelligence.draft(name: clean(r["name"] as? String ?? "Recipe"), minutes: minutes, servings: servings(r["recipeYield"]), ingredients: ingredients, steps: steps)
            return (draft, image(r["image"]))
        }
        return nil
    }

    private static func find(_ json: Any) -> [String: Any]? {
        if let list = json as? [Any] { return list.lazy.compactMap(find).first }
        guard let d = json as? [String: Any] else { return nil }
        let types = (d["@type"] as? [String]) ?? [(d["@type"] as? String) ?? ""]
        if types.contains("Recipe") { return d }
        return (d["@graph"] ?? d["mainEntity"]).flatMap(find)
    }

    private static func steps(_ value: Any?) -> [String] {
        if let s = value as? String { return clean(s, keepLines: true).components(separatedBy: .newlines).map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty } }
        if let d = value as? [String: Any] {
            if let inner = d["itemListElement"] { return steps(inner) }
            return ((d["text"] ?? d["name"]) as? String).map { [clean($0)] } ?? []
        }
        return (value as? [Any])?.flatMap { ($0 as? String).map { [clean($0)] } ?? steps($0) } ?? []
    }

    private static func servings(_ value: Any?) -> Int {
        if let n = value as? Int { return n }
        if let s = value as? String { return s.firstMatch(of: /\d+/).flatMap { Int($0.0) } ?? 0 }
        return (value as? [Any])?.lazy.map(servings).first { $0 > 0 } ?? 0
    }

    private static func image(_ value: Any?) -> String? {
        (value as? String) ?? (value as? [String: Any])?["url"] as? String ?? (value as? [Any])?.first.flatMap(image)
    }

    // MARK: Pages without it

    static func meta(_ name: String, in html: String) -> String? {
        for tag in html.matches(of: /<meta\s[^>]*>/.ignoresCase()) {
            let t = String(tag.0)
            guard t.contains("\"\(name)\"") || t.contains("'\(name)'"), let m = t.firstMatch(of: /content\s*=\s*(?:"([^"]*)"|'([^']*)')/) else { continue }
            let s = clean(String(m.1 ?? m.2 ?? ""))
            if !s.isEmpty { return s }
        }
        return nil
    }

    static func caption(in html: String) -> String {
        let short = [meta("og:title", in: html), meta("og:description", in: html), meta("description", in: html)].compactMap(\.self).joined(separator: "\n")
        let body = html.replacingOccurrences(of: #"(?is)<(script|style|noscript|svg|head)[^>]*>.*?</\1>"#, with: " ", options: .regularExpression)
        return String((short + "\n" + clean(body)).prefix(9000))
    }

    static func clean(_ s: String) -> String { clean(s, keepLines: false) }
    static func clean(_ s: String, keepLines: Bool) -> String {
        var t = s.replacingOccurrences(of: #"(?i)<(br|/p|/li)[^>]*>"#, with: "\n", options: .regularExpression)
            .replacingOccurrences(of: #"<[^>]+>"#, with: " ", options: .regularExpression)
        for (code, char) in ["&nbsp;": " ", "&#39;": "'", "&#x27;": "'", "&rsquo;": "'", "&#8217;": "'", "&quot;": "\"", "&frac12;": "½", "&frac14;": "¼", "&frac34;": "¾",
                             "&deg;": "°", "&ndash;": "–", "&#8211;": "–", "&lt;": "<", "&gt;": ">", "&amp;": "&"] { t = t.replacingOccurrences(of: code, with: char) }
        t = t.replacingOccurrences(of: keepLines ? #"[ \t]+"# : #"\s+"#, with: " ", options: .regularExpression)
        return t.trimmingCharacters(in: .whitespacesAndNewlines)
    }
}
