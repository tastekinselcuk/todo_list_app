import SwiftUI
import Capacitor
import UIKit

@main
struct CapacitorApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) var appDelegate

    var body: some Scene {
        WindowGroup {
            CapacitorView()
                .ignoresSafeArea()
                .background(PrivacySnapshotGuard())
                .onOpenURL { url in
                    SceneDelegateProxy.shared.handle(openURL: url)
                }
                .onContinueUserActivity(NSUserActivityTypeBrowsingWeb) { activity in
                    SceneDelegateProxy.shared.handle(userActivity: activity)
                }
        }
    }
}


/// A native scene-lifecycle shield, rather than a delayed web or SwiftUI render,
/// so UIKit sees an opaque task-switcher snapshot before background suspension.
/// It only covers this scene's own app window and never persists user content.
private struct PrivacySnapshotGuard: UIViewRepresentable {
    func makeUIView(context: Context) -> PrivacySnapshotObserverView {
        PrivacySnapshotObserverView()
    }

    func updateUIView(_ uiView: PrivacySnapshotObserverView, context: Context) {}

    static func dismantleUIView(_ uiView: PrivacySnapshotObserverView, coordinator: ()) {
        uiView.removeShield()
    }
}

private final class PrivacySnapshotObserverView: UIView {
    private var shield: UIView?

    init() {
        super.init(frame: .zero)
        isUserInteractionEnabled = false
        isAccessibilityElement = false
        accessibilityElementsHidden = true
        backgroundColor = .clear
        let center = NotificationCenter.default
        center.addObserver(self, selector: #selector(coverForScene(_:)),
                           name: UIScene.willDeactivateNotification, object: nil)
        center.addObserver(self, selector: #selector(coverForScene(_:)),
                           name: UIScene.didEnterBackgroundNotification, object: nil)
        center.addObserver(self, selector: #selector(uncoverForScene(_:)),
                           name: UIScene.didActivateNotification, object: nil)
    }

    required init?(coder: NSCoder) { fatalError("init(coder:) is not supported") }

    override func didMoveToWindow() {
        super.didMoveToWindow()
        removeShield()
        if let owner = window, owner.windowScene?.activationState != .foregroundActive {
            showShield(in: owner)
        }
    }

    @objc private func coverForScene(_ notification: Notification) {
        guard let scene = notification.object as? UIScene,
              let owner = window, scene === owner.windowScene else { return }
        showShield(in: owner)
    }

    @objc private func uncoverForScene(_ notification: Notification) {
        guard let scene = notification.object as? UIScene,
              let owner = window, scene === owner.windowScene else { return }
        removeShield()
    }

    private func showShield(in owner: UIWindow) {
        if let existing = shield, existing.superview === owner {
            owner.bringSubviewToFront(existing)
            return
        }
        removeShield()
        let cover = UIView(frame: owner.bounds)
        cover.backgroundColor = .systemBackground
        cover.isOpaque = true
        cover.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        cover.isAccessibilityElement = false
        cover.accessibilityElementsHidden = true
        UIView.performWithoutAnimation {
            owner.addSubview(cover)
            owner.bringSubviewToFront(cover)
            owner.layoutIfNeeded()
        }
        shield = cover
    }

    fileprivate func removeShield() {
        shield?.removeFromSuperview()
        shield = nil
    }

    deinit { NotificationCenter.default.removeObserver(self) }
}
