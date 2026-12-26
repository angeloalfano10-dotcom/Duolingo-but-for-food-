import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// Talks to the Butterthumb server. Plain Foundation, so the server check can compile it on Linux.
nonisolated struct CloudSession: Codable, Sendable {
    var access: String
    var refresh: String
    var expires: Date
    var userID: String
}

nonisolated struct CloudListItem: Codable, Sendable, Identifiable {
    var id: String
    var name: String
    var amount: String
    var aisle: String
    var forDishes: [String]
    var probablyHave: Bool
    var ticked: Bool
    var tickedByName: String?
}

nonisolated struct CloudDraft: Codable, Sendable {
    struct Item: Codable, Sendable { var name: String; var quantity: Double?; var unit: String; var estimated: Bool }
    struct Step: Codable, Sendable { var text: String; var timerSeconds: Int?; var safetyNote: String? }
    var name: String
    var servings: Int
    var minutes: Int
    var ingredients: [Item]
    var steps: [Step]
}

nonisolated struct CloudImport: Codable, Sendable { var dishId: String; var draft: CloudDraft }

nonisolated enum CloudError: Error, LocalizedError, Sendable {
    case offline, signedOut
    case server(Int, String)
    var errorDescription: String? {
        switch self {
        case .offline: "You're offline. Try again when you have a connection."
        case .signedOut: "Turn online features on again in Settings."
        case .server(429, _): "That's a lot at once. Wait a minute and try again."
        case .server(_, let message): message.isEmpty ? "The server couldn't do that. Try again." : message
        }
    }
}

/// Where the sign-in is kept between launches.
nonisolated protocol CloudVault: Sendable {
    func load() -> CloudSession?
    func save(_ session: CloudSession?)
}

actor Cloud {
    private let base: URL
    private let key: String
    private let vault: any CloudVault
    private var session: CloudSession?

    init(base: URL, publicKey: String, vault: any CloudVault) {
        self.base = base
        self.key = publicKey
        self.vault = vault
        self.session = vault.load()
    }

    var userID: String? { session?.userID }

    // MARK: Account

    private struct TokenReply: Decodable {
        struct User: Decodable { var id: String }
        var access_token: String
        var refresh_token: String
        var expires_in: Double
        var user: User
    }

    private func keep(_ reply: TokenReply) {
        session = CloudSession(access: reply.access_token, refresh: reply.refresh_token, expires: Date().addingTimeInterval(reply.expires_in), userID: reply.user.id)
        vault.save(session)
    }

    /// A guest account: no name, email or password.
    func signInAsGuest() async throws {
        if session != nil { return }
        keep(try decode(await send("auth/v1/signup", body: [:], token: nil)))
    }

    private func token() async throws -> String {
        guard let now = session else { throw CloudError.signedOut }
        if now.expires.timeIntervalSinceNow > 60 { return now.access }
        do {
            keep(try decode(await send("auth/v1/token", query: "grant_type=refresh_token", body: ["refresh_token": now.refresh], token: nil)))
        } catch CloudError.server(let status, _) where status == 400 || status == 401 {
            session = nil
            vault.save(nil)
            throw CloudError.signedOut
        }
        return session?.access ?? now.access
    }

    /// Deletes everything the server holds for this account, then signs out.
    func deleteAccount() async throws {
        let bearer = try await token()
        _ = try await send("functions/v1/account-delete", body: ["confirm": true], token: bearer)
        session = nil
        vault.save(nil)
    }

    // MARK: Household

    /// The household this account cooks in, made the first time it's asked for.
    func household(named name: String = "Home") async throws -> String {
        struct Row: Decodable { var id: String }
        let rows: [Row] = try decode(await send("rest/v1/households", method: "GET", query: "select=id&order=created_at&limit=1", token: try await token()))
        if let first = rows.first { return first.id }
        return try decode(await rpc("create_household", ["household_name": name]))
    }

    // MARK: Shopping list

    func shoppingList(household: String) async throws -> [CloudListItem] {
        try decode(await rpc("get_shopping_list", ["household": household]))
    }

    /// Pass the same `mutation` again when retrying, so nothing is added twice.
    @discardableResult
    func addItem(household: String, name: String, quantity: Double? = nil, unit: String = "piece", mutation: UUID = UUID()) async throws -> String {
        var body: [String: Any] = ["household": household, "item_name": name, "unit": unit, "estimated": false, "probably_have": false, "mutation_id": mutation.uuidString.lowercased()]
        if let quantity { body["quantity"] = quantity }
        return try decode(await rpc("add_shopping_list_item", body))
    }

    func tick(item: String, _ ticked: Bool, mutation: UUID = UUID()) async throws {
        _ = try await rpc("tick_shopping_item", ["item": item, "ticked": ticked, "mutation_id": mutation.uuidString.lowercased()])
    }

    // MARK: Recipes

    func importRecipe(household: String, url: String? = nil, text: String? = nil, mutation: UUID = UUID()) async throws -> CloudImport {
        var body: [String: Any] = ["householdId": household, "mutationId": mutation.uuidString.lowercased()]
        if let url { body["url"] = url }
        if let text { body["text"] = text }
        return try decode(await send("functions/v1/import-recipe", body: body, token: try await token()))
    }

    // MARK: Requests

    private func rpc(_ name: String, _ body: [String: Any]) async throws -> Data {
        try await send("rest/v1/rpc/\(name)", body: body, token: try await token())
    }

    private func decode<T: Decodable>(_ data: Data) throws -> T {
        do { return try JSONDecoder().decode(T.self, from: data) }
        catch { throw CloudError.server(200, "The server sent something this app doesn't understand.") }
    }

    private func send(_ path: String, method: String = "POST", query: String? = nil, body: [String: Any]? = nil, token: String?) async throws -> Data {
        var parts = URLComponents(url: base.appendingPathComponent(path), resolvingAgainstBaseURL: false)!
        parts.query = query
        var request = URLRequest(url: parts.url!, timeoutInterval: 30)
        request.httpMethod = method
        request.setValue(key, forHTTPHeaderField: "apikey")
        request.setValue("Bearer \(token ?? key)", forHTTPHeaderField: "Authorization")
        if let body {
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = try JSONSerialization.data(withJSONObject: body)
        }
        let data: Data, response: URLResponse
        do { (data, response) = try await URLSession.shared.data(for: request) }
        catch { throw CloudError.offline }
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(status) else {
            let fields = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
            let message = ["message", "msg", "error_description", "error"].compactMap { fields?[$0] as? String }.first
            throw CloudError.server(status, message ?? "")
        }
        return data
    }
}
