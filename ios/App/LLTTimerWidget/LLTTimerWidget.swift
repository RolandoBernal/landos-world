import ActivityKit
import SwiftUI
import WidgetKit

/// Live Activity UI for the LLT timers (Phase 3, Step 2): the timer's
/// title and a live countdown — nothing else. The countdown is rendered
/// by the system from a closed date interval, so it stays correct while
/// the app is suspended and stops at zero instead of counting past it.
///
/// Styled after Apple's Timer Live Activity for lock-screen visibility:
/// solid black pill, small label, large right-aligned countdown. Colors
/// are LLT's theme greens from css/lee-lee-diabetes.css — the lighter
/// --lee-lee-green (#7ABE59, ~9.3:1 on black) for the countdown, the
/// --lee-lee-accent (#0DB02B, ~7.3:1 on black) for the label.
@main
struct LLTTimerWidgetBundle: WidgetBundle {
    var body: some Widget {
        LLTTimerLiveActivityWidget()
    }
}

struct LLTTimerLiveActivityWidget: Widget {
    /// --lee-lee-green (#7ABE59): the more legible green on black.
    private static let countdownColor = Color(red: 122 / 255, green: 190 / 255, blue: 89 / 255)
    /// --lee-lee-accent (#0DB02B).
    private static let labelColor = Color(red: 13 / 255, green: 176 / 255, blue: 43 / 255)

    var body: some WidgetConfiguration {
        ActivityConfiguration(for: LLTTimerActivityAttributes.self) { context in
            // Lock screen / banner presentation.
            HStack(alignment: .lastTextBaseline, spacing: 10) {
                Spacer()
                Text(context.attributes.title)
                    .font(.system(size: 15, weight: .semibold, design: .rounded))
                    .foregroundStyle(Self.labelColor)
                    .lineLimit(1)
                Text(timerInterval: Self.range(for: context), countsDown: true)
                    .font(.system(size: 44, weight: .regular, design: .rounded).monospacedDigit())
                    .foregroundStyle(Self.countdownColor)
                    .multilineTextAlignment(.trailing)
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
            }
            .padding(.horizontal, 20)
            .padding(.vertical, 14)
            .activityBackgroundTint(Color.black)
            .activitySystemActionForegroundColor(Self.countdownColor)
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    Text(context.attributes.title)
                        .font(.system(size: 14, weight: .semibold, design: .rounded))
                        .foregroundStyle(Self.labelColor)
                        .lineLimit(1)
                        .minimumScaleFactor(0.8)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    Text(timerInterval: Self.range(for: context), countsDown: true)
                        .font(.system(size: 34, weight: .regular, design: .rounded).monospacedDigit())
                        .foregroundStyle(Self.countdownColor)
                        .multilineTextAlignment(.trailing)
                        .lineLimit(1)
                        .minimumScaleFactor(0.7)
                }
            } compactLeading: {
                Image(systemName: "timer")
                    .foregroundStyle(Self.labelColor)
            } compactTrailing: {
                Text(timerInterval: Self.range(for: context), countsDown: true)
                    .font(.caption.monospacedDigit())
                    .foregroundStyle(Self.countdownColor)
                    .frame(width: 48)
            } minimal: {
                Image(systemName: "timer")
                    .foregroundStyle(Self.labelColor)
            }
            .keylineTint(Self.labelColor)
        }
    }

    /// Closed interval for the system-rendered countdown: from the
    /// timer's start to its current end. A closed interval is what makes
    /// the rendered countdown clamp at zero at expiry.
    private static func range(
        for context: ActivityViewContext<LLTTimerActivityAttributes>
    ) -> ClosedRange<Date> {
        let start = Date(timeIntervalSince1970: context.attributes.startedAt / 1000)
        let end = Date(timeIntervalSince1970: max(context.state.endsAt, context.attributes.startedAt + 1000) / 1000)
        return start...end
    }
}
