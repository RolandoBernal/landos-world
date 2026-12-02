import ActivityKit
import Capacitor
import Foundation

/// Minimal project-owned bridge from the LLT pre-meal timer to
/// ActivityKit (Phase 3, Step 2). Registered by BridgeViewController —
/// no third-party plugin, no push support, no App Group.
///
/// The web timer service is the single source of truth. This bridge only
/// mirrors what it is told:
/// - `start` is idempotent: an activity for the same `startedAt` is kept
///   (or corrected if `endsAt` moved); any other activity is replaced,
///   so duplicates cannot accumulate.
/// - `update` moves `endsAt` on the current activity; with no activity
///   (e.g. the user dismissed it on the lock screen) it is a no-op.
/// - `end` ends every LLT timer activity immediately.
///
/// Expiry while the app is suspended: `staleDate` is set to `endsAt`, so
/// iOS marks the activity stale at expiry and the system-rendered
/// countdown stops at zero — but iOS does NOT remove the activity on its
/// own. The web layer reconciles on launch/foreground and calls `end`,
/// which is what removes it. The Step 1 local notification remains the
/// expiry alert; this display is a convenience only.
///
/// Diagnostic logging (spike only): every bridge call and its outcome
/// goes to the Xcode console as `[LLT-LA]`, so a device run names the
/// exact link that breaks instead of failing silently. ActivityKit calls
/// run on the main actor — the plugin method already arrives on the main
/// thread, and an unstructured Task would hop off it.
@objc(LLTTimerLiveActivityPlugin)
public class LLTTimerLiveActivityPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "LLTTimerLiveActivityPlugin"
    public let jsName = "LLTTimerLiveActivity"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "start", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "update", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "end", returnType: CAPPluginReturnPromise),
    ]

    private func log(_ message: String) {
        NSLog("[LLT-LA] %@", message)
    }

    @objc func start(_ call: CAPPluginCall) {
        guard #available(iOS 16.2, *) else {
            log("start: unsupported (below iOS 16.2)")
            call.resolve(["started": false, "reason": "unsupported"])
            return
        }
        guard ActivityAuthorizationInfo().areActivitiesEnabled else {
            log("start: disabled")
            call.resolve(["started": false, "reason": "disabled"])
            return
        }
        guard let purpose = call.getString("purpose"),
              let title = call.getString("title"),
              let startedAt = call.getDouble("startedAt"),
              let endsAt = call.getDouble("endsAt") else {
            log("start: missing purpose/title/startedAt/endsAt")
            call.reject("purpose, title, startedAt and endsAt are required")
            return
        }
        log("start: purpose=\(purpose) startedAt=\(startedAt) endsAt=\(endsAt)")
        Task { @MainActor in
            let existing = Activity<LLTTimerActivityAttributes>.activities
            if let match = existing.first(where: { $0.attributes.startedAt == startedAt }) {
                if match.content.state.endsAt != endsAt {
                    await match.update(Self.content(endsAt: endsAt))
                }
                log("start: kept existing activity \(match.id)")
                call.resolve(["started": true, "activityId": match.id])
                return
            }
            for activity in existing {
                await activity.end(nil, dismissalPolicy: .immediate)
            }
            let attributes = LLTTimerActivityAttributes(
                purpose: purpose, title: title, startedAt: startedAt)
            do {
                let activity = try Activity.request(
                    attributes: attributes, content: Self.content(endsAt: endsAt), pushType: nil)
                log("start: started activity \(activity.id)")
                call.resolve(["started": true, "activityId": activity.id])
            } catch {
                log("start: request-failed: \(error)")
                call.resolve(["started": false, "reason": "request-failed", "error": "\(error)"])
            }
        }
    }

    @objc func update(_ call: CAPPluginCall) {
        guard #available(iOS 16.2, *), let endsAt = call.getDouble("endsAt") else {
            log("update: unsupported or missing endsAt")
            call.resolve(["updated": false])
            return
        }
        Task { @MainActor in
            guard let activity = Activity<LLTTimerActivityAttributes>.activities.first else {
                log("update: no activity")
                call.resolve(["updated": false])
                return
            }
            await activity.update(Self.content(endsAt: endsAt))
            log("update: endsAt=\(endsAt)")
            call.resolve(["updated": true])
        }
    }

    @objc func end(_ call: CAPPluginCall) {
        guard #available(iOS 16.2, *) else {
            log("end: unsupported (below iOS 16.2)")
            call.resolve(["ended": 0])
            return
        }
        Task { @MainActor in
            let activities = Activity<LLTTimerActivityAttributes>.activities
            for activity in activities {
                await activity.end(nil, dismissalPolicy: .immediate)
            }
            log("end: ended \(activities.count)")
            call.resolve(["ended": activities.count])
        }
    }

    @available(iOS 16.2, *)
    private static func content(endsAt: Double) -> ActivityContent<LLTTimerActivityAttributes.ContentState> {
        ActivityContent(
            state: LLTTimerActivityAttributes.ContentState(endsAt: endsAt),
            staleDate: Date(timeIntervalSince1970: endsAt / 1000))
    }
}
