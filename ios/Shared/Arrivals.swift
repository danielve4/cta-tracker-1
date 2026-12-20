import Foundation

/// One train on its way to the station, from Train Tracker's ttarrivals.
struct Arrival: Codable, Hashable {
    let lineCode: String     // Train Tracker's rt: "Blue", "Brn"
    let destination: String  // destNm: "O'Hare", "Forest Park"
    let run: String
    let arrival: Date
    let isApproaching: Bool
    let isScheduled: Bool    // timetable only, or Train Tracker lost the run (isFlt)
    let isDelayed: Bool

    var line: TrainLine? { TrainLine(anyName: lineCode) }

    /// Whole minutes away at `now`, the way the platform signs count.
    func minutes(at now: Date) -> Int {
        max(0, Int((arrival.timeIntervalSince(now) / 60).rounded(.down)))
    }

    func label(at now: Date) -> String {
        let minutes = minutes(at: now)
        return isApproaching || minutes <= 1 ? "Due" : "\(minutes)"
    }
}

/// The trains on one line to one destination: one row on a widget.
struct ArrivalGroup: Hashable, Identifiable {
    let lineCode: String
    let destination: String
    let arrivals: [Arrival]

    var id: String { "\(lineCode)|\(destination)" }
    var line: TrainLine? { TrainLine(anyName: lineCode) }

    /// "Due, 6, 14 min", or "8 min".
    func times(at now: Date, limit: Int) -> String {
        let labels = arrivals.prefix(limit).map { $0.label(at: now) }
        guard let last = labels.last else { return "" }
        return labels.joined(separator: ", ") + (last == "Due" ? "" : " min")
    }

    var firstIsScheduled: Bool { arrivals.first?.isScheduled ?? false }
    var firstIsDelayed: Bool { arrivals.first?.isDelayed ?? false }
}

struct StationArrivals: Codable, Hashable {
    let stationName: String?
    let arrivals: [Arrival]
    let fetchedAt: Date

    /// The trains still to come at `now`, on `line` (or every line), a row per line and
    /// destination, soonest first.
    func groups(at now: Date, line: TrainLine?) -> [ArrivalGroup] {
        let upcoming = arrivals
            .filter { $0.arrival.timeIntervalSince(now) > -30 }
            .filter { line == nil || $0.line == line }
            .sorted { $0.arrival < $1.arrival }
        var order: [String] = []
        var byKey: [String: [Arrival]] = [:]
        for arrival in upcoming {
            let key = "\(arrival.lineCode)|\(arrival.destination)"
            if byKey[key] == nil { order.append(key) }
            byKey[key, default: []].append(arrival)
        }
        return order.compactMap { key in
            guard let list = byKey[key], let first = list.first else { return nil }
            return ArrivalGroup(lineCode: first.lineCode, destination: first.destination, arrivals: list)
        }
    }
}

enum ArrivalsClient {
    static func fetch(stationID: String) async throws -> StationArrivals {
        var components = URLComponents(url: CTA.apiBase.appendingPathComponent("trainstoparrivals"), resolvingAgainstBaseURL: false)!
        components.queryItems = [URLQueryItem(name: "stopId", value: stationID)]
        var request = URLRequest(url: components.url!)
        request.cachePolicy = .reloadIgnoringLocalCacheData
        request.timeoutInterval = 15
        let (data, _) = try await URLSession.shared.data(for: request)
        return try parse(data)
    }

    static func parse(_ data: Data, fetchedAt: Date = Date()) throws -> StationArrivals {
        guard let json = try JSONSerialization.jsonObject(with: data) as? [String: Any],
              let ctatt = json["ctatt"] as? [String: Any] else {
            throw WidgetError("CTA sent something unexpected.")
        }
        let code = (ctatt["errCd"] as? String) ?? (ctatt["errCd"] as? NSNumber)?.stringValue ?? "0"
        if code != "0" {
            throw WidgetError((ctatt["errNm"] as? String) ?? "CTA error \(code).")
        }
        // Train Tracker's JSON is converted from XML, so a single train can arrive as an object.
        let raw: [[String: Any]]
        if let list = ctatt["eta"] as? [[String: Any]] {
            raw = list
        } else if let one = ctatt["eta"] as? [String: Any] {
            raw = [one]
        } else {
            raw = []
        }
        let arrivals = raw.compactMap { eta -> Arrival? in
            func text(_ key: String) -> String { (eta[key] as? String) ?? (eta[key] as? NSNumber)?.stringValue ?? "" }
            guard let time = ctaDate(text("arrT")) else { return nil }
            return Arrival(
                lineCode: text("rt"),
                destination: text("destNm"),
                run: text("rn"),
                arrival: time,
                isApproaching: text("isApp") == "1",
                isScheduled: text("isSch") == "1" || text("isFlt") == "1",
                isDelayed: text("isDly") == "1"
            )
        }
        let name = (raw.first?["staNm"] as? String)
        return StationArrivals(stationName: name, arrivals: arrivals, fetchedAt: fetchedAt)
    }

    /// CTA times are Chicago wall-clock with no offset: "2026-12-19T20:14:32".
    private static let formatter: DateFormatter = {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = CTA.chicago
        formatter.dateFormat = "yyyy-MM-dd'T'HH:mm:ss"
        return formatter
    }()

    static func ctaDate(_ text: String) -> Date? {
        formatter.date(from: text)
    }
}
