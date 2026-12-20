import SwiftUI
import WidgetKit

@main
struct CTAWidgetsApp: App {
    var body: some Scene {
        WindowGroup {
            ContentView()
        }
    }
}

/// The favorites the widget offers first, kept in the shared group so the widget can read them.
@MainActor
final class FavoritesModel: ObservableObject {
    @Published private(set) var favorites: [FavoriteStop] = FavoritesStore.load()
    @Published private(set) var stations: [Station] = []
    @Published var phone: String = FavoritesStore.syncPhone
    @Published var importMessage: String?
    @Published var importing = false

    func loadStations() async {
        stations = await StationDirectory.stations()
    }

    func contains(_ favorite: FavoriteStop) -> Bool {
        favorites.contains { $0.id == favorite.id }
    }

    func toggle(_ favorite: FavoriteStop) {
        if contains(favorite) {
            favorites.removeAll { $0.id == favorite.id }
        } else {
            favorites.append(favorite)
        }
        save()
    }

    func remove(at offsets: IndexSet) {
        favorites.remove(atOffsets: offsets)
        save()
    }

    func move(from source: IndexSet, to destination: Int) {
        favorites.move(fromOffsets: source, toOffset: destination)
        save()
    }

    /// Adds the web app's train favorites that are not here yet, in the web app's order.
    func importFromWebApp() async {
        let digits = phone.filter(\.isNumber)
        guard digits.count == 10 else {
            importMessage = "Enter the 10 digit number you sync favorites with in the web app's Settings."
            return
        }
        importing = true
        defer { importing = false }
        do {
            let found = try await FavoritesStore.fetchFromWebApp(phone: digits)
            FavoritesStore.syncPhone = digits
            let new = found.filter { !contains($0) }
            favorites.append(contentsOf: new)
            save()
            if found.isEmpty {
                importMessage = "No train favorites in the web app yet. Bus stops come later."
            } else if new.isEmpty {
                importMessage = "Already up to date."
            } else {
                importMessage = "Added \(new.count) \(new.count == 1 ? "stop" : "stops")."
            }
        } catch {
            importMessage = error.localizedDescription
        }
    }

    private func save() {
        FavoritesStore.save(favorites)
        WidgetCenter.shared.reloadAllTimelines()
    }
}

struct ContentView: View {
    @StateObject private var model = FavoritesModel()
    @State private var showingSearch = false
    @State private var path: [FavoriteStop] = []

    var body: some View {
        NavigationStack(path: $path) {
            List {
                Section {
                    if model.favorites.isEmpty {
                        Text("No favorites yet. Import them from the web app or add a station.")
                            .foregroundStyle(.secondary)
                    }
                    ForEach(model.favorites) { favorite in
                        NavigationLink(value: favorite) {
                            StopLabel(name: favorite.name, lines: favorite.line.map { [$0] } ?? lines(of: favorite))
                        }
                    }
                    .onDelete(perform: model.remove)
                    .onMove(perform: model.move)
                } header: {
                    Text("Favorites")
                } footer: {
                    Text("The widget lists these first when you pick its stop, then every station. A new widget shows the first one.")
                }

                Section {
                    TextField("Phone number", text: $model.phone)
                        .keyboardType(.numberPad)
                        .textContentType(.telephoneNumber)
                    Button {
                        Task { await model.importFromWebApp() }
                    } label: {
                        if model.importing {
                            ProgressView()
                        } else {
                            Text("Import Train Favorites")
                        }
                    }
                    .disabled(model.importing)
                    if let message = model.importMessage {
                        Text(message)
                            .font(.footnote)
                            .foregroundStyle(.secondary)
                    }
                } header: {
                    Text("From the Web App")
                } footer: {
                    Text("Use the number you save favorites with in the web app's Settings, under Sync Favorites.")
                }

                Section("Adding the Widget") {
                    Text("Long-press the Home Screen, tap Edit, then Add Widget, and pick CTA Widgets. To change its stop, long-press the widget and tap Edit Widget.")
                        .font(.footnote)
                }
            }
            .navigationTitle("CTA Widgets")
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    EditButton()
                }
                ToolbarItem(placement: .topBarTrailing) {
                    Button {
                        showingSearch = true
                    } label: {
                        Label("Add Station", systemImage: "plus")
                    }
                }
            }
            .navigationDestination(for: FavoriteStop.self) { stop in
                StopArrivalsView(stop: stop)
            }
            .sheet(isPresented: $showingSearch) {
                StationSearchView(model: model)
            }
            .task { await model.loadStations() }
            .onOpenURL(perform: open)
        }
    }

    private func lines(of favorite: FavoriteStop) -> [TrainLine] {
        model.stations.first { $0.id == favorite.stationID }?.lines ?? []
    }

    /// The widget opens "ctawidgets://stop/Blue:40570".
    private func open(_ url: URL) {
        guard url.host() == "stop", let entry = url.pathComponents.dropFirst().first else { return }
        let (line, stationID) = FavoriteStop.parse(entry)
        let name = model.favorites.first { $0.id == entry }?.name
            ?? model.stations.first { $0.id == stationID }?.name
            ?? "Station \(stationID)"
        path = [FavoriteStop(line: line, stationID: stationID, name: name)]
    }
}

struct StopLabel: View {
    let name: String
    let lines: [TrainLine]

    var body: some View {
        HStack(spacing: 10) {
            HStack(spacing: 3) {
                ForEach(lines, id: \.self) { line in
                    Circle().fill(line.color).frame(width: 10, height: 10)
                }
            }
            .frame(minWidth: 10)
            VStack(alignment: .leading, spacing: 1) {
                Text(name)
                if !lines.isEmpty {
                    Text(lines.map(\.name).joined(separator: ", ") + (lines.count == 1 ? " Line" : " Lines"))
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
            }
        }
        .accessibilityElement(children: .combine)
    }
}

/// Every station, searchable; each line at a station is its own favorite.
struct StationSearchView: View {
    @ObservedObject var model: FavoritesModel
    @Environment(\.dismiss) private var dismiss
    @State private var query = ""

    private var results: [Station] {
        let words = query.lowercased().split(separator: " ").map(String.init)
        guard !words.isEmpty else { return model.stations }
        return model.stations.filter { station in
            let haystack = (station.name + " " + station.lines.map(\.name).joined(separator: " ")).lowercased()
            return words.allSatisfy { haystack.contains($0) }
        }
    }

    var body: some View {
        NavigationStack {
            List {
                if model.stations.isEmpty {
                    ProgressView("Loading stations")
                }
                ForEach(results) { station in
                    ForEach(station.lines.isEmpty ? [nil] : station.lines.map(Optional.some), id: \.self) { line in
                        let favorite = FavoriteStop(line: line, stationID: station.id, name: station.name)
                        Button {
                            model.toggle(favorite)
                        } label: {
                            HStack {
                                StopLabel(name: station.name, lines: line.map { [$0] } ?? [])
                                Spacer()
                                Image(systemName: model.contains(favorite) ? "star.fill" : "star")
                                    .foregroundStyle(model.contains(favorite) ? .yellow : .secondary)
                            }
                        }
                        .tint(.primary)
                    }
                }
            }
            .searchable(text: $query, placement: .navigationBarDrawer(displayMode: .always), prompt: "Station or line")
            .navigationTitle("Add Station")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { dismiss() }
                }
            }
            .task { await model.loadStations() }
        }
    }
}

/// A stop's arrivals in the app, where a widget tap lands.
struct StopArrivalsView: View {
    let stop: FavoriteStop
    @State private var arrivals: StationArrivals?
    @State private var error: String?

    var body: some View {
        TimelineView(.periodic(from: .now, by: 30)) { context in
            List {
                if let error {
                    Text(error).foregroundStyle(.secondary)
                }
                if let arrivals {
                    let groups = arrivals.groups(at: context.date, line: stop.line)
                    if groups.isEmpty {
                        Text("No trains listed right now.").foregroundStyle(.secondary)
                    }
                    ForEach(groups) { group in
                        HStack {
                            Circle().fill(group.line?.color ?? .gray).frame(width: 10, height: 10)
                            Text(group.destination)
                            Spacer()
                            Text(group.times(at: context.date, limit: 4))
                                .monospacedDigit()
                                .italic(group.firstIsScheduled)
                                .fontWeight(.semibold)
                        }
                    }
                    Text("Updated \(arrivals.fetchedAt.formatted(date: .omitted, time: .standard))")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                } else if error == nil {
                    ProgressView()
                }
                if let line = stop.line {
                    Link("Open in CTA Tracker", destination: CTA.webArrivals(line: line, stationID: stop.stationID, name: stop.name))
                }
            }
        }
        .navigationTitle(stop.name)
        .refreshable { await load() }
        .task {
            while !Task.isCancelled {
                await load()
                try? await Task.sleep(for: .seconds(30))
            }
        }
    }

    private func load() async {
        do {
            arrivals = try await ArrivalsClient.fetch(stationID: stop.stationID)
            error = nil
        } catch {
            self.error = error.localizedDescription
        }
    }
}
