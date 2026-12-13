import Capacitor
import Foundation
import UIKit

/// Minimal project-owned bridge for file export in the native app.
///
/// The web layer's Blob-download export works in a browser but silently
/// does nothing inside the Capacitor web view, which has no
/// browser-download handling. This bridge receives a filename and text
/// from js/landos-world-export.js, writes a real file to the temporary
/// directory, and presents the iOS share sheet so the user can save it
/// to Files, AirDrop it, mail it, and so on. Registered by
/// BridgeViewController — no third-party plugin.
///
/// Resolves with `completed`: false when the user dismisses the sheet
/// without choosing an action, so the web layer can report the export
/// honestly instead of claiming success.
@objc(LandosWorldExportPlugin)
public class LandosWorldExportPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "LandosWorldExportPlugin"
    public let jsName = "LandosWorldExport"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "shareTextFile", returnType: CAPPluginReturnPromise),
    ]

    @objc func shareTextFile(_ call: CAPPluginCall) {
        guard let filename = call.getString("filename"),
              let text = call.getString("text") else {
            call.reject("filename and text are required")
            return
        }
        // Only a plain file name may reach the file system; the file
        // extension is what tells iOS the file type, so the web layer's
        // mimeType is not needed here.
        let safeName = (filename as NSString).lastPathComponent
        guard !safeName.isEmpty, safeName != ".", safeName != ".." else {
            call.reject("filename is invalid")
            return
        }
        DispatchQueue.main.async { [weak self] in
            guard let presenter = self?.bridge?.viewController else {
                call.reject("Export is not available right now")
                return
            }
            if presenter.presentedViewController != nil {
                call.reject("An export is already in progress")
                return
            }
            let fileURL = FileManager.default.temporaryDirectory
                .appendingPathComponent(safeName)
            do {
                try text.write(to: fileURL, atomically: true, encoding: .utf8)
            } catch {
                call.reject("Unable to prepare the export file: \(error.localizedDescription)")
                return
            }
            let sheet = UIActivityViewController(
                activityItems: [fileURL], applicationActivities: nil)
            sheet.completionWithItemsHandler = { activityType, completed, _, error in
                if let error {
                    call.reject("Export failed: \(error.localizedDescription)")
                } else {
                    call.resolve([
                        "completed": completed,
                        "activityType": activityType?.rawValue ?? "",
                    ])
                }
            }
            // The app is universal: on iPad the sheet is a popover and
            // needs an anchor or presentation crashes.
            if let popover = sheet.popoverPresentationController {
                popover.sourceView = presenter.view
                popover.sourceRect = CGRect(
                    x: presenter.view.bounds.midX,
                    y: presenter.view.bounds.midY,
                    width: 0, height: 0)
                popover.permittedArrowDirections = []
            }
            presenter.present(sheet, animated: true)
        }
    }
}
