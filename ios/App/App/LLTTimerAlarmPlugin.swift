import AlarmKit
import Capacitor
import Foundation
import SwiftUI

/// Minimal project-owned bridge from the LLT timers to AlarmKit
/// (Phase 3, Step 3). Registered by BridgeViewController — no
/// third-party plugin, no entitlement (AlarmKit has none; the
/// NSAlarmKitUsageDescription in Info.plist plus the user's
/// authorization are the whole gate).
///
/// Shape, deliberately the smallest one: a fixed-time system alarm at
/// the timer's endsAt, alert presentation only. The countdown display
/// stays with the existing Live Activity (Step 2), so this needs no
/// AlarmKit countdown presentation and no widget-extension change.
/// The alarm rings through Silent mode and Focus until stopped —
/// the one failure mode the Step 1 local notification cannot fix.
///
/// The web timer service is the single source of truth. This bridge
/// only mirrors what it is told, under one fixed alarm ID (the
/// AlarmKit counterpart of notification id 7331), so schedule
/// replaces and cancel removes exactly one alarm:
/// - `schedule` resolves `{ scheduled: true }`, or
///   `{ scheduled: false, reason }` on iOS < 26 ("unsupported"),
///   denied authorization ("denied"), or any AlarmKit error. The web
///   layer falls back to the Step 1 local notification whenever this
///   resolves false, so the timer's expiry alert never depends on
///   AlarmKit being available or authorized.
/// - `cancel` removes the alarm if one exists; a no-op otherwise.
///
/// Privacy: the alarm carries only the timer's approved display
/// title — no record or health data of any kind. Convenience
/// reminder only, never a guaranteed medical alert.
@available(iOS 26.0, *)
private struct LLTTimerAlarmMetadata: AlarmMetadata {}

@objc(LLTTimerAlarmPlugin)
public class LLTTimerAlarmPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "LLTTimerAlarmPlugin"
    public let jsName = "LLTTimerAlarm"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "schedule", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "cancel", returnType: CAPPluginReturnPromise),
    ]

    /// One LLT timer at a time, one alarm: the fixed ID every
    /// schedule replaces and every cancel removes.
    private static let alarmID = UUID(uuidString: "73310000-0000-4000-8000-000000007331")!

    @objc func schedule(_ call: CAPPluginCall) {
        guard #available(iOS 26.0, *) else {
            call.resolve(["scheduled": false, "reason": "unsupported"])
            return
        }
        guard let title = call.getString("title"),
              let endsAt = call.getDouble("endsAt") else {
            call.reject("title and endsAt are required")
            return
        }
        let fireDate = Date(timeIntervalSince1970: endsAt / 1000)
        guard fireDate > Date() else {
            call.resolve(["scheduled": false, "reason": "past"])
            return
        }
        Task { @MainActor in
            do {
                let manager = AlarmManager.shared
                switch manager.authorizationState {
                case .authorized:
                    break
                case .notDetermined:
                    let state = try await manager.requestAuthorization()
                    guard state == .authorized else {
                        call.resolve(["scheduled": false, "reason": "denied"])
                        return
                    }
                case .denied:
                    call.resolve(["scheduled": false, "reason": "denied"])
                    return
                @unknown default:
                    call.resolve(["scheduled": false, "reason": "denied"])
                    return
                }
                // Replace, never accumulate: adjusting the timer
                // reschedules under the same fixed ID.
                try? manager.cancel(id: Self.alarmID)
                let alert = AlarmPresentation.Alert(
                    title: "\(title)",
                    stopButton: AlarmButton(
                        text: "Stop",
                        textColor: .black,
                        systemImageName: "stop.fill"))
                let attributes = AlarmAttributes<LLTTimerAlarmMetadata>(
                    presentation: AlarmPresentation(alert: alert),
                    // LLT's --lee-lee-accent (#0DB02B), matching the
                    // Live Activity label; black stop text on it is
                    // ~7.3:1, the same pairing the widget uses.
                    tintColor: Color(red: 13 / 255, green: 176 / 255, blue: 43 / 255))
                let configuration = AlarmManager.AlarmConfiguration<LLTTimerAlarmMetadata>.alarm(
                    schedule: .fixed(fireDate),
                    attributes: attributes,
                    // The same bundle-root chime the Step 1
                    // notification plays; AlarmKit repeats it until
                    // the alarm is stopped.
                    sound: .named("llt-timer-alert.wav"))
                _ = try await manager.schedule(id: Self.alarmID, configuration: configuration)
                call.resolve(["scheduled": true])
            } catch {
                // Any AlarmKit failure resolves false so the web
                // layer falls back to the local notification.
                call.resolve(["scheduled": false, "reason": "error", "error": "\(error)"])
            }
        }
    }

    @objc func cancel(_ call: CAPPluginCall) {
        guard #available(iOS 26.0, *) else {
            call.resolve(["cancelled": false, "reason": "unsupported"])
            return
        }
        try? AlarmManager.shared.cancel(id: Self.alarmID)
        call.resolve(["cancelled": true])
    }
}
