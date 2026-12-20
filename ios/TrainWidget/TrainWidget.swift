import AppIntents
import SwiftUI
import WidgetKit

@main
struct TrainWidgetBundle: WidgetBundle {
    var body: some Widget {
        TrainArrivalsWidget()
    }
}

struct TrainArrivalsWidget: Widget {
    let kind = "TrainArrivals"

    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: kind, intent: SelectStopIntent.self, provider: ArrivalsProvider()) { entry in
            ArrivalsWidgetView(entry: entry)
        }
        .configurationDisplayName("Train Arrivals")
        .description("The next 'L' trains at a stop. Long-press and Edit Widget to pick a favorite or any station.")
        .supportedFamilies([.systemSmall, .systemMedium, .systemLarge, .accessoryRectangular, .accessoryInline])
    }
}

// MARK: - Timeline

struct ArrivalsEntry: TimelineEntry {
    let date: Date
    let stop: StopEntity?
    let arrivals: StationArrivals?
    let error: String?

    var groups: [ArrivalGroup] { arrivals?.groups(at: date, line: stop?.line) ?? [] }
    var stationName: String { stop?.name ?? arrivals?.stationName ?? "Train Arrivals" }

    static let sample: ArrivalsEntry = {
        let now = Date()
        func train(_ dest: String, _ minutes: Double, app: Bool = false) -> Arrival {
            Arrival(lineCode: "Blue", destination: dest, run: "1", arrival: now.addingTimeInterval(minutes * 60),
                    isApproaching: app, isScheduled: false, isDelayed: false)
        }
        let stop = StopEntity(favorite: FavoriteStop(line: .blue, stationID: "40570", name: "California"), station: nil)
        let arrivals = StationArrivals(
            stationName: "California",
            arrivals: [train("O'Hare", 1, app: true), train("Forest Park", 4), train("O'Hare", 9), train("Forest Park", 12), train("O'Hare", 17)],
            fetchedAt: now)
        return ArrivalsEntry(date: now, stop: stop, arrivals: arrivals, error: nil)
    }()
}

struct ArrivalsProvider: AppIntentTimelineProvider {
    func placeholder(in context: Context) -> ArrivalsEntry {
        .sample
    }

    func snapshot(for configuration: SelectStopIntent, in context: Context) async -> ArrivalsEntry {
        if context.isPreview && configuration.stop == nil && FavoritesStore.load().isEmpty {
            return .sample
        }
        return await load(configuration)
    }

    func timeline(for configuration: SelectStopIntent, in context: Context) async -> Timeline<ArrivalsEntry> {
        let first = await load(configuration)
        guard first.arrivals != nil else {
            return Timeline(entries: [first], policy: .after(Date().addingTimeInterval(5 * 60)))
        }
        // One answer from CTA, counted down a minute at a time. iOS decides when the next reload
        // really happens (a few times an hour at most); the refresh button asks for one now.
        let start = first.date
        let entries = (0..<20).map { minute in
            ArrivalsEntry(date: start.addingTimeInterval(Double(minute) * 60), stop: first.stop, arrivals: first.arrivals, error: nil)
        }
        return Timeline(entries: entries, policy: .after(start.addingTimeInterval(5 * 60)))
    }

    private func load(_ configuration: SelectStopIntent) async -> ArrivalsEntry {
        var stop = configuration.stop
        if stop == nil {
            stop = await StopQuery().defaultResult()
        }
        guard let stop else {
            return ArrivalsEntry(date: Date(), stop: nil, arrivals: nil, error: "Long-press, then Edit Widget to pick a stop.")
        }
        do {
            let arrivals = try await ArrivalsClient.fetch(stationID: stop.stationID)
            return ArrivalsEntry(date: Date(), stop: stop, arrivals: arrivals, error: nil)
        } catch {
            return ArrivalsEntry(date: Date(), stop: stop, arrivals: nil, error: error.localizedDescription)
        }
    }
}

// MARK: - Views

struct ArrivalsWidgetView: View {
    @Environment(\.widgetFamily) private var family
    let entry: ArrivalsEntry

    var body: some View {
        content
            .containerBackground(for: .widget) { Color(.systemBackground) }
            .widgetURL(deepLink)
    }

    @ViewBuilder
    private var content: some View {
        switch family {
        case .accessoryInline:
            inline
        case .accessoryRectangular:
            rectangular
        default:
            board
        }
    }

    private var deepLink: URL? {
        guard let stop = entry.stop else { return URL(string: "ctawidgets://favorites") }
        return URL(string: "ctawidgets://stop/\(stop.id)")
    }

    // Home screen

    private var rowLimit: Int {
        switch family {
        case .systemSmall: 3
        case .systemMedium: 4
        default: 9
        }
    }

    private var timeLimit: Int { family == .systemSmall ? 2 : 3 }

    private var board: some View {
        VStack(alignment: .leading, spacing: family == .systemSmall ? 4 : 6) {
            header
            if let error = entry.error, entry.arrivals == nil {
                Spacer(minLength: 0)
                Text(error)
                    .font(.caption)
                    .foregroundStyle(.secondary)
                Spacer(minLength: 0)
            } else if entry.groups.isEmpty {
                Spacer(minLength: 0)
                Text("No trains listed right now.")
                    .font(.caption)
                    .foregroundStyle(.secondary)
                Spacer(minLength: 0)
            } else {
                ForEach(entry.groups.prefix(rowLimit)) { group in
                    row(group)
                }
                Spacer(minLength: 0)
            }
            footer
        }
    }

    private var header: some View {
        HStack(alignment: .firstTextBaseline, spacing: 4) {
            Text(entry.stationName)
                .font(family == .systemSmall ? .subheadline : .headline)
                .fontWeight(.bold)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
            Spacer(minLength: 0)
            if entry.stop != nil {
                Button(intent: RefreshArrivalsIntent()) {
                    Image(systemName: "arrow.clockwise")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(.secondary)
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Refresh")
            }
        }
    }

    private func row(_ group: ArrivalGroup) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 6) {
            Circle()
                .fill(group.line?.color ?? .gray)
                .frame(width: 8, height: 8)
                .accessibilityHidden(true)
            if family == .systemSmall {
                VStack(alignment: .leading, spacing: 0) {
                    Text(group.destination)
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                    times(group)
                        .font(.subheadline.weight(.semibold))
                }
            } else {
                Text(group.destination)
                    .font(.subheadline)
                    .lineLimit(1)
                Spacer(minLength: 4)
                times(group)
                    .font(.subheadline.weight(.semibold))
            }
        }
        .accessibilityElement(children: .combine)
    }

    private func times(_ group: ArrivalGroup) -> some View {
        Text(group.times(at: entry.date, limit: timeLimit))
            .monospacedDigit()
            .italic(group.firstIsScheduled)
            .foregroundStyle(group.firstIsScheduled ? .secondary : .primary)
            .lineLimit(1)
    }

    private var footer: some View {
        Group {
            if let arrivals = entry.arrivals {
                let note = entry.groups.first?.firstIsDelayed == true ? "Delayed. " : ""
                Text("\(note)Updated \(arrivals.fetchedAt.formatted(date: .omitted, time: .shortened))")
            } else if entry.stop != nil {
                Text("Couldn't reach CTA")
            }
        }
        .font(.caption2)
        .foregroundStyle(.secondary)
        .lineLimit(1)
    }

    // Lock screen

    private var rectangular: some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(entry.stationName)
                .font(.headline)
                .widgetAccentable()
                .lineLimit(1)
            if entry.groups.isEmpty {
                Text(entry.error ?? "No trains listed")
                    .font(.caption)
                    .lineLimit(2)
            } else {
                ForEach(entry.groups.prefix(2)) { group in
                    HStack(spacing: 4) {
                        Text(group.destination).lineLimit(1)
                        Spacer(minLength: 2)
                        Text(group.times(at: entry.date, limit: 2)).monospacedDigit()
                    }
                    .font(.caption)
                }
            }
        }
    }

    private var inline: some View {
        if let group = entry.groups.first {
            let soonest = group.arrivals[0].label(at: entry.date)
            let when = soonest == "Due" ? "due" : "\(soonest) min"
            return Text("\(entry.stationName): \(group.destination) \(when)")
        }
        return Text("\(entry.stationName): no trains")
    }
}

#Preview(as: .systemSmall) {
    TrainArrivalsWidget()
} timeline: {
    ArrivalsEntry.sample
}

#Preview(as: .systemMedium) {
    TrainArrivalsWidget()
} timeline: {
    ArrivalsEntry.sample
}
