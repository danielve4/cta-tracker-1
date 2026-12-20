import AppIntents
import WidgetKit

/// A stop the widget can be set to: a favorite (one line at a station) or any station (every line).
struct StopEntity: AppEntity {
    let id: String  // "Blue:40570", or "40570" for every line
    let name: String
    let line: TrainLine?
    let lines: [TrainLine]
    let isFavorite: Bool

    var stationID: String { FavoriteStop.parse(id).stationID }

    static var typeDisplayRepresentation: TypeDisplayRepresentation = "Stop"
    static var defaultQuery = StopQuery()

    var displayRepresentation: DisplayRepresentation {
        DisplayRepresentation(title: "\(name)", subtitle: "\(subtitle)")
    }

    var subtitle: String {
        if let line {
            return "\(line.name) Line"
        }
        let names = lines.map(\.name)
        switch names.count {
        case 0: return "Every line"
        case 1: return "\(names[0]) Line"
        default: return names.joined(separator: ", ") + " Lines"
        }
    }

    init(favorite: FavoriteStop, station: Station?) {
        id = favorite.id
        name = station?.name ?? favorite.name
        line = favorite.line
        lines = favorite.line.map { [$0] } ?? station?.lines ?? []
        isFavorite = true
    }

    init(station: Station) {
        id = station.id
        name = station.name
        line = nil
        lines = station.lines
        isFavorite = false
    }
}

/// What the widget's Edit screen lists: favorites first, then every station, with search.
struct StopQuery: EntityStringQuery {
    func entities(for identifiers: [StopEntity.ID]) async throws -> [StopEntity] {
        let stations = await StationDirectory.stations()
        let favorites = FavoritesStore.load()
        return identifiers.compactMap { id in
            let (line, stationID) = FavoriteStop.parse(id)
            let station = stations.first { $0.id == stationID }
            if let favorite = favorites.first(where: { $0.id == id }) {
                return StopEntity(favorite: favorite, station: station)
            }
            if let line {
                // A favorite since removed from the app still shows that line.
                return StopEntity(favorite: FavoriteStop(line: line, stationID: stationID, name: station?.name ?? "Station \(stationID)"), station: station)
            }
            return station.map(StopEntity.init(station:))
        }
    }

    func entities(matching string: String) async throws -> [StopEntity] {
        let words = string.lowercased().split(separator: " ").map(String.init)
        let stations = await StationDirectory.stations()
        let favorites = favoriteEntities(stations: stations)
        guard !words.isEmpty else { return favorites + stations.map(StopEntity.init(station:)) }
        func matches(_ name: String, _ extra: String) -> Bool {
            let haystack = (name + " " + extra).lowercased()
            return words.allSatisfy { haystack.contains($0) }
        }
        let favoriteHits = favorites.filter { matches($0.name, $0.subtitle) }
        let stationHits = stations
            .map(StopEntity.init(station:))
            .filter { matches($0.name, $0.subtitle) }
        return favoriteHits + stationHits
    }

    func suggestedEntities() async throws -> IntentItemCollection<StopEntity> {
        let stations = await StationDirectory.stations()
        let favorites = favoriteEntities(stations: stations)
        let all = stations.map(StopEntity.init(station:))
        var sections: [IntentItemSection<StopEntity>] = []
        if !favorites.isEmpty {
            sections.append(IntentItemSection("Favorites", items: favorites.map(item)))
        }
        sections.append(IntentItemSection("All Stations", items: all.map(item)))
        return IntentItemCollection(sections: sections)
    }

    /// A widget added without picking anything shows the first favorite.
    func defaultResult() async -> StopEntity? {
        let stations = await StationDirectory.stations()
        return favoriteEntities(stations: stations).first
    }

    private func item(_ stop: StopEntity) -> IntentItem<StopEntity> {
        IntentItem(stop, title: "\(stop.name)", subtitle: "\(stop.subtitle)")
    }

    private func favoriteEntities(stations: [Station]) -> [StopEntity] {
        FavoritesStore.load().map { favorite in
            StopEntity(favorite: favorite, station: stations.first { $0.id == favorite.stationID })
        }
    }
}

struct SelectStopIntent: WidgetConfigurationIntent {
    static var title: LocalizedStringResource = "Choose a Stop"
    static var description = IntentDescription("Pick one of your favorites, or search for any 'L' station.")

    @Parameter(title: "Stop")
    var stop: StopEntity?

    init() {}

    init(stop: StopEntity?) {
        self.stop = stop
    }
}

/// The widget's refresh button. WidgetKit reloads the timeline once this returns.
struct RefreshArrivalsIntent: AppIntent {
    static var title: LocalizedStringResource = "Refresh Arrivals"
    static var isDiscoverable = false

    func perform() async throws -> some IntentResult {
        .result()
    }
}
