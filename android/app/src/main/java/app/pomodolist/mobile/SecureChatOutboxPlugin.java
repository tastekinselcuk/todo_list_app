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
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.Arrays;
import java.util.Locale;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

@CapacitorPlugin(name = "SecureChatOutbox")
public final class SecureChatOutboxPlugin extends Plugin {
    private static final String NAMESPACE = "pomodolist.chat-outbox.v1.";
    private static final String ERROR = "CHAT_OUTBOX_UNAVAILABLE";
    private static final int MAX_BYTES = 262144;
    private static final int IV_LENGTH = 12;
    private static final int GCM_TAG_LENGTH = 16;
    private static final byte VERSION = 1;
    private static final int MAX_CIPHERTEXT = 1 + IV_LENGTH + MAX_BYTES + GCM_TAG_LENGTH;
    // Keep all plugin instances serialized; the web bridge also queues writes and clears.
    private static final Object LOCK = new Object();

    private static String account(PluginCall call) {
        String value = call.getString("accountId");
        if (value == null || !value.matches("^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$")) {
            throw new IllegalArgumentException(ERROR);
        }
        return value.toLowerCase(Locale.ROOT);
    }

    private static KeyStore keyStore() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        return store;
    }

    private static SecretKey key(String account, boolean create) throws Exception {
        String alias = NAMESPACE + account;
        KeyStore store = keyStore();
        if (store.containsAlias(alias)) {
            SecretKey existing = (SecretKey) store.getKey(alias, null);
            if (existing == null) throw new IllegalStateException(ERROR);
            return existing;
        }
        if (!create) throw new IllegalStateException(ERROR);
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(alias,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setRandomizedEncryptionRequired(true)
                .setKeySize(256).build());
        return generator.generateKey();
    }

    private AtomicFile file(String account) throws Exception {
        File directory = new File(getContext().getNoBackupFilesDir(), "secure-chat-outbox-v1");
        if (!directory.isDirectory() && !directory.mkdirs()) throw new IllegalStateException(ERROR);
        return new AtomicFile(new File(directory, account + ".gcm"));
    }

    private static boolean hasCommittedRecord(AtomicFile file) {
        return file.getBaseFile().exists() || new File(file.getBaseFile().getPath() + ".bak").exists();
    }

    private static boolean hasAnyRecord(AtomicFile file) {
        return hasCommittedRecord(file) || new File(file.getBaseFile().getPath() + ".new").exists();
    }

    private static byte[] aad(String account) {
        return (NAMESPACE + account).getBytes(StandardCharsets.UTF_8);
    }

    private static byte[] readBounded(AtomicFile file) throws Exception {
        try (FileInputStream in = file.openRead(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[8192];
            int count;
            while ((count = in.read(buffer)) != -1) {
                if (out.size() + count > MAX_CIPHERTEXT) throw new IllegalStateException(ERROR);
                out.write(buffer, 0, count);
            }
            byte[] bytes = out.toByteArray();
            if (bytes.length < 1 + IV_LENGTH + GCM_TAG_LENGTH || bytes[0] != VERSION) {
                throw new IllegalStateException(ERROR);
            }
            return bytes;
        }
    }

    @PluginMethod
    public void read(PluginCall call) {
        synchronized (LOCK) {
            try {
                String account = account(call);
                AtomicFile target = file(account);
                JSObject result = new JSObject();
                if (!hasCommittedRecord(target)) {
                    // An interrupted initial write is not a confirmed empty outbox.
                    if (hasAnyRecord(target)) throw new IllegalStateException(ERROR);
                    keyStore();
                    result.put("value", JSONObject.NULL);
                } else {
                    byte[] bytes = readBounded(target);
                    Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
                    cipher.init(Cipher.DECRYPT_MODE, key(account, false),
                            new GCMParameterSpec(128, Arrays.copyOfRange(bytes, 1, 1 + IV_LENGTH)));
                    cipher.updateAAD(aad(account));
                    byte[] plain = cipher.doFinal(Arrays.copyOfRange(bytes, 1 + IV_LENGTH, bytes.length));
                    if (plain.length > MAX_BYTES) throw new IllegalStateException(ERROR);
                    result.put("value", StandardCharsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(plain)).toString());
                }
                call.resolve(result);
            } catch (Exception ignored) { call.reject(ERROR, ERROR); }
        }
    }

    @PluginMethod
    public void write(PluginCall call) {
        synchronized (LOCK) {
            AtomicFile target = null;
            FileOutputStream stream = null;
            try {
                String account = account(call);
                String value = call.getString("value");
                if (value == null || value.length() > MAX_BYTES) throw new IllegalArgumentException(ERROR);
                byte[] plain = value.getBytes(StandardCharsets.UTF_8);
                if (plain.length > MAX_BYTES) throw new IllegalArgumentException(ERROR);
                target = file(account);
                Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
                cipher.init(Cipher.ENCRYPT_MODE, key(account, !hasAnyRecord(target)));
                cipher.updateAAD(aad(account));
                byte[] iv = cipher.getIV();
                if (iv.length != IV_LENGTH) throw new IllegalStateException(ERROR);
                byte[] encrypted = cipher.doFinal(plain);
                byte[] record = new byte[1 + iv.length + encrypted.length];
                record[0] = VERSION;
                System.arraycopy(iv, 0, record, 1, iv.length);
                System.arraycopy(encrypted, 0, record, 1 + iv.length, encrypted.length);
                stream = target.startWrite();
                stream.write(record);
                target.finishWrite(stream);
                stream = null;
                // Confirm the actual committed ciphertext, not just AtomicFile's void result.
                if (!Arrays.equals(record, readBounded(target))) throw new IllegalStateException(ERROR);
                call.resolve();
            } catch (Exception ignored) {
                if (target != null && stream != null) target.failWrite(stream);
                // An atomic failure must not silently discard the previously durable outbox.
                call.reject(ERROR, ERROR);
            }
        }
    }

    @PluginMethod
    public void clear(PluginCall call) {
        synchronized (LOCK) {
            try {
                String account = account(call);
                // Revoke decryptability even if the directory cannot be accessed.
                // Never reuse a revoked key.
                KeyStore store = keyStore();
                String alias = NAMESPACE + account;
                if (store.containsAlias(alias)) store.deleteEntry(alias);
                if (store.containsAlias(alias)) throw new IllegalStateException(ERROR);
                AtomicFile target = file(account);
                target.delete();
                if (hasAnyRecord(target)) throw new IllegalStateException(ERROR);
                call.resolve();
            } catch (Exception ignored) { call.reject(ERROR, ERROR); }
        }
    }
}
