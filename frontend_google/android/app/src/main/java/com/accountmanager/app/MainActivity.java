package com.accountmanager.app;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.view.View;
import android.view.Window;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import androidx.core.content.FileProvider;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        try {
            Window window = getWindow();
            int darkBg = Color.parseColor("#0a0f1e");
            window.getDecorView().setBackgroundColor(darkBg);
            window.setStatusBarColor(darkBg);
            window.setNavigationBarColor(darkBg);

            WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, window.getDecorView());
            if (controller != null) {
                controller.setAppearanceLightStatusBars(false);
                controller.setAppearanceLightNavigationBars(false);
            }

            View contentView = findViewById(android.R.id.content);
            if (contentView != null) {
                contentView.setBackgroundColor(darkBg);
                ViewCompat.setOnApplyWindowInsetsListener(contentView, (v, windowInsets) -> {
                    Insets insets = windowInsets.getInsets(
                        WindowInsetsCompat.Type.systemBars()
                            | WindowInsetsCompat.Type.displayCutout()
                            | WindowInsetsCompat.Type.ime()
                    );
                    v.setPadding(insets.left, insets.top, insets.right, insets.bottom);
                    return WindowInsetsCompat.CONSUMED;
                });
                ViewCompat.requestApplyInsets(contentView);
            }
        } catch (Exception ignored) {
        }

        try {
            if (getBridge() != null && getBridge().getWebView() != null) {
                WebView webView = getBridge().getWebView();
                webView.setBackgroundColor(Color.parseColor("#0a0f1e"));
                webView.addJavascriptInterface(new AndroidNativeBridge(), "AndroidNative");
            }
        } catch (Exception ignored) {
        }

        try {
            WebView.setWebContentsDebuggingEnabled(true);
        } catch (Exception ignored) {
        }
    }

    public class AndroidNativeBridge {
        @JavascriptInterface
        public String readStoreFile(String key) {
            try {
                String safeName = "store_" + key.replaceAll("[^a-zA-Z0-9_\\-]", "_") + ".json";
                File file = new File(getFilesDir(), safeName);
                if (!file.exists()) return "";
                try (FileInputStream fis = new FileInputStream(file);
                     ByteArrayOutputStream bos = new ByteArrayOutputStream()) {
                    byte[] buf = new byte[4096];
                    int len;
                    while ((len = fis.read(buf)) != -1) {
                        bos.write(buf, 0, len);
                    }
                    return bos.toString("UTF-8");
                }
            } catch (Exception e) {
                return "";
            }
        }

        @JavascriptInterface
        public boolean writeStoreFile(String key, String content) {
            try {
                String safeName = "store_" + key.replaceAll("[^a-zA-Z0-9_\\-]", "_") + ".json";
                File file = new File(getFilesDir(), safeName);
                try (FileOutputStream fos = new FileOutputStream(file, false)) {
                    fos.write((content != null ? content : "").getBytes(StandardCharsets.UTF_8));
                    fos.flush();
                }
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public String saveAndShareFile(String fileName, String content, boolean openShareSheet) {
            String safeName = (fileName == null || fileName.trim().isEmpty())
                ? "export.txt"
                : fileName.replaceAll("[\\\\/:*?\"<>|]", "_");
            byte[] bytes = (content != null ? content : "").getBytes(StandardCharsets.UTF_8);
            String savedDisplayPath = "";

            // 1. Save to system Downloads folder on Android 10+ (no storage permission needed)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                try {
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.Downloads.DISPLAY_NAME, safeName);
                    values.put(MediaStore.Downloads.MIME_TYPE, "application/octet-stream");
                    values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);

                    ContentResolver resolver = getContentResolver();
                    Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                    if (uri != null) {
                        try (OutputStream os = resolver.openOutputStream(uri)) {
                            if (os != null) {
                                os.write(bytes);
                                os.flush();
                                savedDisplayPath = "Download/" + safeName;
                            }
                        }
                    }
                } catch (Exception ignored) {
                }
            }

            // 2. Write to cache and optionally open system Share Sheet (WeChat / QQ / Files)
            try {
                File cacheFile = new File(getCacheDir(), safeName);
                try (FileOutputStream fos = new FileOutputStream(cacheFile, false)) {
                    fos.write(bytes);
                    fos.flush();
                }
                if (savedDisplayPath.isEmpty()) {
                    savedDisplayPath = cacheFile.getAbsolutePath();
                }

                if (openShareSheet) {
                    Uri shareUri = FileProvider.getUriForFile(
                        MainActivity.this,
                        getPackageName() + ".fileprovider",
                        cacheFile
                    );
                    Intent sendIntent = new Intent(Intent.ACTION_SEND);
                    sendIntent.setType("*/*");
                    sendIntent.putExtra(Intent.EXTRA_STREAM, shareUri);
                    sendIntent.putExtra(Intent.EXTRA_TITLE, safeName);
                    sendIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

                    runOnUiThread(() -> {
                        try {
                            Intent chooser = Intent.createChooser(sendIntent, "导出 / 发送文件: " + safeName);
                            startActivity(chooser);
                        } catch (Exception ignored) {
                        }
                    });
                }
            } catch (Exception ignored) {
            }

            return savedDisplayPath;
        }
    }
}
