package app.pomodolist.mobile;

import android.os.Build;
import android.os.Bundle;
import android.view.WindowManager;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private boolean resumed;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(SecureAuthStoragePlugin.class);
        registerPlugin(SensitiveClipboardPlugin.class);
        registerPlugin(SecureChatOutboxPlugin.class);
        super.onCreate(savedInstanceState);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            // Hide task-switcher snapshots without disabling normal foreground screenshots.
            setRecentsScreenshotEnabled(false);
        } else {
            // Older Android only offers FLAG_SECURE; protect inactive windows before
            // the task-switcher snapshot and restore normal capture when active.
            updateLegacySnapshotProtection(false);
        }
        EdgeToEdge.enable(this);
    }

    private void updateLegacySnapshotProtection(boolean focused) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) return;
        if (resumed && focused) {
            getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
        } else {
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        resumed = true;
        updateLegacySnapshotProtection(hasWindowFocus());
    }

    @Override
    public void onPause() {
        resumed = false;
        updateLegacySnapshotProtection(false);
        super.onPause();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        updateLegacySnapshotProtection(hasFocus);
    }
}
