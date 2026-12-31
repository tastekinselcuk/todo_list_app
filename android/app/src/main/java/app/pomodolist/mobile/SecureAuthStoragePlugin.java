package app.pomodolist.mobile;

import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.AtomicFile;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONObject;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import java.util.Arrays;

@CapacitorPlugin(name = "SecureAuthStorage")
public class SecureAuthStoragePlugin extends Plugin {
    private static final String ALIAS = "pomodolist.auth.aes.v1";
    private static final int IV_LENGTH = 12;
    private static final String ERROR = "AUTH_STORAGE_UNAVAILABLE";
    private KeyStore keyStore() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        return store;
    }
    private SecretKey key(boolean create) throws Exception {
        KeyStore store = keyStore();
        if (store.containsAlias(ALIAS)) return (SecretKey) store.getKey(ALIAS, null);
        if (!create) throw new IllegalStateException(ERROR);
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(ALIAS,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256).setRandomizedEncryptionRequired(true).build());
        return generator.generateKey();
    }
    private AtomicFile file(String key) throws Exception {
        if (key == null || !key.matches("^sb-[a-zA-Z0-9_-]{1,100}-auth-token(?:-code-verifier|-user|-flows-code-verifier|-native-pending-flow|-native-recovery|-native-push|-flow-[a-zA-Z0-9_-]{8,64}-code-verifier)?$"))
            throw new IllegalArgumentException(ERROR);
        // This directory is inherently excluded from Android Auto Backup and
        // device-transfer backup. The encryption key never leaves Keystore.
        File directory = new File(getContext().getNoBackupFilesDir(), "secure-auth");
        if (!directory.isDirectory() && !directory.mkdirs()) throw new IllegalStateException(ERROR);
        return new AtomicFile(new File(directory, key));
    }
    private boolean hasRecord(AtomicFile file) {
        return file.getBaseFile().exists() || new File(file.getBaseFile().getPath() + ".bak").exists();
    }
    @PluginMethod
    public synchronized void getItem(PluginCall call) {
        try {
            String name = call.getString("key");
            AtomicFile file = file(name);
            JSObject result = new JSObject();
            if (!hasRecord(file)) {
                // Verify Keystore access before ever reporting secure storage ready.
                key(true);
                result.put("value", JSONObject.NULL);
            } else {
                byte[] encoded = file.readFully();
                if (encoded.length < IV_LENGTH + 16) throw new IllegalStateException(ERROR);
                Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
                cipher.init(Cipher.DECRYPT_MODE, key(false), new GCMParameterSpec(128, Arrays.copyOf(encoded, IV_LENGTH)));
                cipher.updateAAD(name.getBytes(StandardCharsets.UTF_8));
                result.put("value", new String(cipher.doFinal(Arrays.copyOfRange(encoded, IV_LENGTH, encoded.length)), StandardCharsets.UTF_8));
            }
            call.resolve(result);
        } catch (Exception ignored) { call.reject(ERROR, ERROR); }
    }
    @PluginMethod
    public synchronized void setItem(PluginCall call) {
        AtomicFile target = null;
        FileOutputStream stream = null;
        try {
            String name = call.getString("key");
            String value = call.getString("value");
            target = file(name);
            if (value == null) throw new IllegalArgumentException(ERROR);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, key(!hasRecord(target)));
            cipher.updateAAD(name.getBytes(StandardCharsets.UTF_8));
            byte[] iv = cipher.getIV();
            if (iv.length != IV_LENGTH) throw new IllegalStateException(ERROR);
            byte[] encrypted = cipher.doFinal(value.getBytes(StandardCharsets.UTF_8));
            stream = target.startWrite();
            stream.write(iv);
            stream.write(encrypted);
            target.finishWrite(stream);
            stream = null;
            // AtomicFile.finishWrite is void: confirm the committed ciphertext,
            // never assume success after a filesystem rename/write failure.
            byte[] expected = new byte[iv.length + encrypted.length];
            System.arraycopy(iv, 0, expected, 0, iv.length);
            System.arraycopy(encrypted, 0, expected, iv.length, encrypted.length);
            if (!Arrays.equals(expected, target.readFully())) throw new IllegalStateException(ERROR);
            call.resolve();
        } catch (Exception ignored) {
            if (target != null) {
                if (stream != null) target.failWrite(stream);
                // Never deliberately retain an older session after a failed replacement.
                target.delete();
            }
            call.reject(ERROR, ERROR);
        }
    }
    @PluginMethod
    public synchronized void removeItem(PluginCall call) {
        try {
            AtomicFile target = file(call.getString("key"));
            target.delete();
            if (hasRecord(target)) throw new IllegalStateException(ERROR);
            call.resolve();
        } catch (Exception ignored) { call.reject(ERROR, ERROR); }
    }
}
