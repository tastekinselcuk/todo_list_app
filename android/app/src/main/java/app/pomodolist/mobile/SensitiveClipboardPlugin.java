package app.pomodolist.mobile;

import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.os.PersistableBundle;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.nio.charset.StandardCharsets;

@CapacitorPlugin(name="SensitiveClipboard")
public class SensitiveClipboardPlugin extends Plugin {
    @PluginMethod
    public void copy(PluginCall call) {
        try {
            String value = call.getString("value");
            if (value == null || value.getBytes(StandardCharsets.UTF_8).length > 10 * 1024 * 1024) {
                call.reject("CLIPBOARD_UNAVAILABLE"); return;
            }
            ClipboardManager clipboard = (ClipboardManager) getContext().getSystemService(Context.CLIPBOARD_SERVICE);
            if (clipboard == null) { call.reject("CLIPBOARD_UNAVAILABLE"); return; }
            ClipData clip = ClipData.newPlainText("Pomodolist", value);
            // Android 13+ hides sensitive content in the clipboard overlay.
            // Literal documented compatibility key works on older SDKs; it
            // does not itself promise clipboard expiration on older devices.
            PersistableBundle extras = new PersistableBundle();
            extras.putBoolean("android.content.extra.IS_SENSITIVE", true);
            clip.getDescription().setExtras(extras);
            clipboard.setPrimaryClip(clip);
            call.resolve();
        } catch (Exception ignored) { call.reject("CLIPBOARD_UNAVAILABLE"); }
    }
}
