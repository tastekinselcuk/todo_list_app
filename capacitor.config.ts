import type { CapacitorConfig } from '@capacitor/cli'
import { KeyboardResize } from '@capacitor/keyboard'

// The native app always loads its compiled local asset bundle. Do not add
// server.url or wildcard allowNavigation in production: external URLs are
// opened explicitly by the platform adapter, not in the privileged WebView.
// The bundle identifier remains provisional until release registration.
const config: CapacitorConfig = {
  appId: 'app.pomodolist.mobile',
  appName: 'Pomodolist',
  webDir: 'dist-mobile',
  loggingBehavior: 'none',
  android: { allowMixedContent: false },
  plugins: {
    // Capacitor 9 owns Android SystemBars insets. Its native implementation
    // warns against the legacy Keyboard.resizeOnFullScreen workaround.
    // The mobile Vite entry already emits viewport-fit=cover.
    SystemBars: { initialViewportFitValueHint: 'cover' },
    Keyboard: {
      resize: KeyboardResize.Native,
      autoBackdropColor: 'dom',
    },
  },
}
export default config
