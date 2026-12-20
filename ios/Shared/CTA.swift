import Foundation
import SwiftUI

/// Addresses and storage shared by the app and the widget.
enum CTA {
    /// The web app's Worker: Train Tracker arrivals and /traindata, the same calls the web app makes.
    static let apiBase = URL(string: "https://cta-api-proxy.danve4.workers.dev")!
    /// The web app itself, and its favorites sync (POST /myfavorites).
    static let webBase = URL(string: "https://cta.danielvega.dev")!

    /// The app and the widget read the same favorites and station list through this group.
    static let appGroup = "group.dev.danielvega.ctawidgets"

    static var defaults: UserDefaults {
        UserDefaults(suiteName: appGroup) ?? .standard
    }

    static var sharedFolder: URL {
        FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: appGroup)
            ?? FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
    }

    static let chicago = TimeZone(identifier: "America/Chicago")!

    /// The web app's arrivals screen for a station.
    static func webArrivals(line: TrainLine, stationID: String, name: String) -> URL {
        let encodedName = name.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? name
        return URL(string: "\(webBase.absoluteString)/train-arrivals/\(line.rawValue)/\(stationID)/\(encodedName)")!
    }
}

/// An 'L' line, named by Train Tracker's route code ("Brn", "G"), which arrivals and the web
/// app's favorites both use.
enum TrainLine: String, CaseIterable, Codable, Hashable {
    case red = "Red", blue = "Blue", brown = "Brn", green = "G"
    case orange = "Org", purple = "P", pink = "Pink", yellow = "Y"

    var name: String {
        switch self {
        case .red: "Red"
        case .blue: "Blue"
        case .brown: "Brown"
        case .green: "Green"
        case .orange: "Orange"
        case .purple: "Purple"
        case .pink: "Pink"
        case .yellow: "Yellow"
        }
    }

    /// Reads "Blue Line", "Brown", "Brn" or "G" alike, since /traindata and Train Tracker differ.
    init?(anyName raw: String) {
        let trimmed = raw.replacingOccurrences(of: " Line", with: "").trimmingCharacters(in: .whitespaces)
        if let line = TrainLine(rawValue: trimmed) {
            self = line
        } else if let line = TrainLine.allCases.first(where: { $0.name.caseInsensitiveCompare(trimmed) == .orderedSame }) {
            self = line
        } else {
            return nil
        }
    }

    var color: Color {
        switch self {
        case .red: Color(red: 198 / 255, green: 12 / 255, blue: 48 / 255)
        case .blue: Color(red: 0, green: 161 / 255, blue: 222 / 255)
        case .brown: Color(red: 98 / 255, green: 54 / 255, blue: 27 / 255)
        case .green: Color(red: 0, green: 155 / 255, blue: 58 / 255)
        case .orange: Color(red: 249 / 255, green: 70 / 255, blue: 28 / 255)
        case .purple: Color(red: 82 / 255, green: 35 / 255, blue: 152 / 255)
        case .pink: Color(red: 226 / 255, green: 126 / 255, blue: 166 / 255)
        case .yellow: Color(red: 249 / 255, green: 227 / 255, blue: 0)
        }
    }

    var order: Int { TrainLine.allCases.firstIndex(of: self) ?? 0 }
}

// MARK: - Stations

struct Station: Codable, Hashable, Identifiable {
    let id: String  // CTA station map id, e.g. "40570"
    let name: String
    let lines: [TrainLine]
}

/// Every 'L' station, from the Worker's /traindata (the same list the web app uses). The last good
/// copy is kept in the shared folder, and refreshed once it is a day old.
enum StationDirectory {
    private struct Snapshot: Codable {
        let savedAt: Date
        let stations: [Station]
    }

    private static var cacheURL: URL { CTA.sharedFolder.appendingPathComponent("stations.json") }
    private static var memory: Snapshot?

    static func stations() async -> [Station] {
        let cached = readCache()
        if let cached, Date().timeIntervalSince(cached.savedAt) < 24 * 60 * 60, !cached.stations.isEmpty {
            return cached.stations
        }
        if let fresh = try? await fetch(), !fresh.isEmpty {
            let snapshot = Snapshot(savedAt: Date(), stations: fresh)
            try? JSONEncoder().encode(snapshot).write(to: cacheURL, options: .atomic)
            memory = snapshot
            return fresh
        }
        return cached?.stations ?? []
    }

    static func station(_ id: String) async -> Station? {
        await stations().first { $0.id == id }
    }

    private static func readCache() -> Snapshot? {
        if let memory {
            return memory
        }
        guard let data = try? Data(contentsOf: cacheURL),
              let snapshot = try? JSONDecoder().decode(Snapshot.self, from: data) else { return nil }
        memory = snapshot
        return snapshot
    }

    private static func fetch() async throws -> [Station] {
        let (data, _) = try await URLSession.shared.data(from: CTA.apiBase.appendingPathComponent("traindata"))
        guard let json = try JSONSerialization.jsonObject(with: data) as? [String: Any],
              let stations = json["stations"] as? [String: [String: Any]] else { return [] }

        var lines: [String: Set<TrainLine>] = [:]
        for (key, value) in json["stopSequences"] as? [String: [String: Any]] ?? [:] {
            guard let line = TrainLine(anyName: (value["line"] as? String) ?? key) else { continue }
            var ids = value["stops"] as? [String] ?? []
            for pattern in value["patterns"] as? [[String]] ?? [] {
                ids.append(contentsOf: pattern)
            }
            for id in ids {
                lines[id, default: []].insert(line)
            }
        }

        return stations.compactMap { id, value -> Station? in
            guard let name = value["name"] as? String else { return nil }
            let served = (lines[id] ?? []).sorted { $0.order < $1.order }
            return Station(id: id, name: name, lines: served)
        }
        .sorted { ($0.name, $0.id) < ($1.name, $1.id) }
    }
}

// MARK: - Favorites

/// A stop the widget can show: a station, and the line to show there or every line.
/// Its id reads like the eLBus keychain's favorites: "Blue:40570", or "40570" for every line.
struct FavoriteStop: Codable, Hashable, Identifiable {
    let line: TrainLine?
    let stationID: String
    let name: String

    var id: String { FavoriteStop.entry(line: line, stationID: stationID) }

    static func entry(line: TrainLine?, stationID: String) -> String {
        line.map { "\($0.rawValue):\(stationID)" } ?? stationID
    }

    static func parse(_ entry: String) -> (line: TrainLine?, stationID: String) {
        let parts = entry.split(separator: ":", maxSplits: 1).map(String.init)
        if parts.count == 2 {
            return (TrainLine(anyName: parts[0]), parts[1])
        }
        return (nil, entry)
    }
}

enum FavoritesStore {
    private static let key = "favorites.v1"
    private static let phoneKey = "sync-phone"

    static func load() -> [FavoriteStop] {
        guard let data = CTA.defaults.data(forKey: key),
              let favorites = try? JSONDecoder().decode([FavoriteStop].self, from: data) else { return [] }
        return favorites
    }

    static func save(_ favorites: [FavoriteStop]) {
        if let data = try? JSONEncoder().encode(favorites) {
            CTA.defaults.set(data, forKey: key)
        }
    }

    static var syncPhone: String {
        get { CTA.defaults.string(forKey: phoneKey) ?? "" }
        set { CTA.defaults.set(newValue, forKey: phoneKey) }
    }

    /// The train stops saved in the web app, through its Settings → Sync Favorites number.
    static func fetchFromWebApp(phone: String) async throws -> [FavoriteStop] {
        var request = URLRequest(url: CTA.webBase.appendingPathComponent("myfavorites"))
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONSerialization.data(withJSONObject: ["id": phone])
        let (data, response) = try await URLSession.shared.data(for: request)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        if status == 404 {
            throw WidgetError("No favorites are saved under that number. Save them in the web app's Settings first.")
        }
        guard status == 200 else {
            throw WidgetError(status == 400 ? "That doesn't look like a 10 digit number." : "The web app didn't answer (\(status)).")
        }
        let list = try JSONSerialization.jsonObject(with: data) as? [[String: Any]] ?? []
        return list.compactMap { item in
            guard (item["type"] as? String) == "train" else { return nil }
            let stationID: String
            if let number = item["stopId"] as? NSNumber {
                stationID = number.stringValue
            } else if let text = item["stopId"] as? String {
                stationID = text
            } else {
                return nil
            }
            let line = (item["route"] as? String).flatMap(TrainLine.init(anyName:))
            let name = item["stopName"] as? String ?? "Station \(stationID)"
            return FavoriteStop(line: line, stationID: stationID, name: name)
        }
    }
}

struct WidgetError: LocalizedError {
    let message: String
    init(_ message: String) { self.message = message }
    var errorDescription: String? { message }
}
