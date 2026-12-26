package io.github.amiralrazin.quranscribed;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.view.View;
import android.view.Window;
import androidx.activity.result.ActivityResult;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/**
 * Lightweight local Capacitor plugin for:
 *  1. Matching status & navigation bar colours and icon contrast to the active theme.
 *  2. Exporting and importing backups through Android's system file picker (SAF)
 *     without requesting broad storage permissions.
 */
@CapacitorPlugin(name = "SystemBars")
public class SystemBarsPlugin extends Plugin {

    @PluginMethod
    public void setBars(PluginCall call) {
        String colorHex = call.getString("color", "#ffffff");
        boolean darkIcons = Boolean.TRUE.equals(call.getBoolean("darkIcons", true));
        Activity activity = getActivity();
        if (activity == null) {
            call.resolve();
            return;
        }
        activity.runOnUiThread(() -> {
            try {
                Window window = activity.getWindow();
                int parsed = Color.parseColor(colorHex);
                window.setStatusBarColor(parsed);
                window.setNavigationBarColor(parsed);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    window.setNavigationBarContrastEnforced(false);
                }
                View decor = window.getDecorView();
                WindowInsetsControllerCompat controller =
                    WindowCompat.getInsetsController(window, decor);
                controller.setAppearanceLightStatusBars(darkIcons);
                controller.setAppearanceLightNavigationBars(darkIcons);
                // Keep WebView root background in sync so insets match the theme seamlessly.
                decor.setBackgroundColor(parsed);
                call.resolve();
            } catch (Exception e) {
                call.reject("Failed to update system bars", e);
            }
        });
    }

    @PluginMethod
    public void saveFile(PluginCall call) {
        String filename = call.getString("filename", "quran-scribed-backup.json");
        String mimeType = call.getString("mimeType", "application/json");
        String content = call.getString("content", "");
        if (content == null) {
            call.reject("Missing content");
            return;
        }
        getBridge().saveCall(call);
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType(mimeType);
        intent.putExtra(Intent.EXTRA_TITLE, filename);
        startActivityForResult(call, intent, "handleSaveFileResult");
    }

    @ActivityCallback
    private void handleSaveFileResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            JSObject out = new JSObject();
            out.put("saved", false);
            out.put("cancelled", true);
            call.resolve(out);
            return;
        }
        Uri uri = result.getData().getData();
        String content = call.getString("content", "");
        if (uri == null) {
            JSObject out = new JSObject();
            out.put("saved", false);
            out.put("cancelled", true);
            call.resolve(out);
            return;
        }
        try (OutputStream os = getContext().getContentResolver().openOutputStream(uri, "wt")) {
            if (os == null) {
                call.reject("Could not open chosen file for writing");
                return;
            }
            os.write(content.getBytes(StandardCharsets.UTF_8));
            os.flush();
            JSObject out = new JSObject();
            out.put("saved", true);
            out.put("cancelled", false);
            call.resolve(out);
        } catch (Exception e) {
            call.reject("Could not save file", e);
        }
    }

    @PluginMethod
    public void openFile(PluginCall call) {
        String mimeType = call.getString("mimeType", "application/json");
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("*/*");
        intent.putExtra(Intent.EXTRA_MIME_TYPES, new String[] { mimeType, "text/plain", "application/octet-stream" });
        startActivityForResult(call, intent, "handleOpenFileResult");
    }

    @ActivityCallback
    private void handleOpenFileResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            JSObject out = new JSObject();
            out.put("cancelled", true);
            call.resolve(out);
            return;
        }
        Uri uri = result.getData().getData();
        if (uri == null) {
            JSObject out = new JSObject();
            out.put("cancelled", true);
            call.resolve(out);
            return;
        }
        try (InputStream is = getContext().getContentResolver().openInputStream(uri)) {
            if (is == null) {
                call.reject("Could not open chosen file");
                return;
            }
            StringBuilder sb = new StringBuilder();
            try (BufferedReader reader = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8))) {
                char[] buf = new char[8192];
                int n;
                while ((n = reader.read(buf)) != -1) {
                    sb.append(buf, 0, n);
                }
            }
            JSObject out = new JSObject();
            out.put("cancelled", false);
            out.put("content", sb.toString());
            call.resolve(out);
        } catch (Exception e) {
            call.reject("Could not read file", e);
        }
    }
}
