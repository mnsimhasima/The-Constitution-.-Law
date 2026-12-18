package org.constitutionlaw.app;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "AppUpdater")
public class AppUpdaterPlugin extends Plugin {

    private static final long MAX_APK_BYTES = 150L * 1024L * 1024L;
    private static final int MAX_REDIRECTS = 3;
    private static final String[] TRUSTED_HOST_SUFFIXES = new String[] {
        ".run.app",
        ".supabase.co",
        ".constitutionlaw.org"
    };

    private final ExecutorService downloadExecutor = Executors.newSingleThreadExecutor();
    private volatile File lastDownloadedApk = null;

    @PluginMethod
    public void getInstalledAppInfo(PluginCall call) {
        try {
            Context context = getContext();
            PackageManager pm = context.getPackageManager();
            PackageInfo info = pm.getPackageInfo(context.getPackageName(), 0);
            long versionCode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                ? info.getLongVersionCode()
                : info.versionCode;

            JSObject result = new JSObject();
            result.put("versionName", info.versionName != null ? info.versionName : "2.1.0");
            result.put("versionCode", versionCode);
            result.put("packageName", context.getPackageName());
            call.resolve(result);
        } catch (Exception ex) {
            call.reject("Unable to read installed app version: " + ex.getMessage(), ex);
        }
    }

    @PluginMethod
    public void downloadAndInstallUpdate(PluginCall call) {
        final String rawUrl = call.getString("url", "");
        final String rawFileName = call.getString("fileName", "The-Constitution-and-Law-update.apk");

        if (rawUrl == null || !isTrustedUpdateUrl(rawUrl.trim())) {
            call.reject("Update downloads are restricted to trusted HTTPS release servers.");
            return;
        }

        final String sanitizedName = sanitizeApkFileName(rawFileName);
        final String targetUrl = rawUrl.trim();

        downloadExecutor.execute(() -> {
            HttpURLConnection connection = null;
            try {
                emitProgress(0, 0, -1, "starting");

                File updatesDir = new File(getContext().getCacheDir(), "updates");
                if (!updatesDir.exists() && !updatesDir.mkdirs()) {
                    throw new IllegalStateException("Could not create local update cache directory.");
                }

                // Clean up older cached APKs before writing the new update
                File[] existing = updatesDir.listFiles();
                if (existing != null) {
                    for (File oldFile : existing) {
                        if (oldFile.isFile() && oldFile.getName().endsWith(".apk")) {
                            //noinspection ResultOfMethodCallIgnored
                            oldFile.delete();
                        }
                    }
                }

                File destination = new File(updatesDir, sanitizedName);
                String canonicalDir = updatesDir.getCanonicalPath() + File.separator;
                if (!destination.getCanonicalPath().startsWith(canonicalDir)) {
                    throw new SecurityException("Rejected unsafe update file path.");
                }

                connection = openTrustedHttpsConnection(targetUrl);
                int responseCode = connection.getResponseCode();
                if (responseCode < 200 || responseCode >= 300) {
                    throw new IllegalStateException("Update server returned HTTP " + responseCode);
                }

                long totalBytes = connection.getContentLengthLong();
                if (totalBytes > MAX_APK_BYTES) {
                    throw new IllegalStateException("Update package exceeds maximum permitted size.");
                }
                long downloadedBytes = 0;
                int lastPercent = -1;

                try (
                    InputStream input = new BufferedInputStream(connection.getInputStream(), 16 * 1024);
                    FileOutputStream output = new FileOutputStream(destination)
                ) {
                    byte[] buffer = new byte[16 * 1024];
                    int read;
                    while ((read = input.read(buffer)) != -1) {
                        downloadedBytes += read;
                        if (downloadedBytes > MAX_APK_BYTES) {
                            throw new IllegalStateException("Update download exceeded maximum size limit.");
                        }
                        output.write(buffer, 0, read);

                        if (totalBytes > 0) {
                            int pct = (int) Math.min(100, Math.round((downloadedBytes * 100.0) / totalBytes));
                            if (pct != lastPercent) {
                                lastPercent = pct;
                                emitProgress(pct, downloadedBytes, totalBytes, "downloading");
                            }
                        } else if (downloadedBytes % (256 * 1024) < 16 * 1024) {
                            emitProgress(-1, downloadedBytes, -1, "downloading");
                        }
                    }
                    output.flush();
                }

                if (!isValidApkZipHeader(destination)) {
                    //noinspection ResultOfMethodCallIgnored
                    destination.delete();
                    throw new IllegalStateException("Downloaded update file is not a valid Android APK package.");
                }

                lastDownloadedApk = destination;
                emitProgress(100, downloadedBytes, totalBytes > 0 ? totalBytes : downloadedBytes, "ready");

                Activity activity = getActivity();
                if (activity == null) {
                    call.reject("App activity is no longer available to launch installer.");
                    return;
                }

                activity.runOnUiThread(() -> {
                    try {
                        boolean launched = launchInstallerOrRequestPermission(activity, destination);
                        JSObject res = new JSObject();
                        res.put("installerLaunched", launched);
                        res.put("needsUnknownSourcesPermission", !launched);
                        res.put("bytesDownloaded", destination.length());
                        call.resolve(res);
                    } catch (Exception ex) {
                        call.reject("Could not launch Android installer: " + ex.getMessage(), ex);
                    }
                });
            } catch (Exception ex) {
                emitProgress(0, 0, -1, "error");
                call.reject(ex.getMessage() != null ? ex.getMessage() : "APK update download failed.", ex);
            } finally {
                if (connection != null) {
                    connection.disconnect();
                }
            }
        });
    }

    @PluginMethod
    public void openInstallDownloadedApk(PluginCall call) {
        final File apk = lastDownloadedApk;
        if (apk == null || !apk.exists() || apk.length() == 0) {
            call.reject("No downloaded update APK is ready yet.");
            return;
        }

        Activity activity = getActivity();
        if (activity == null) {
            call.reject("App activity unavailable.");
            return;
        }

        activity.runOnUiThread(() -> {
            try {
                boolean launched = launchInstallerOrRequestPermission(activity, apk);
                JSObject res = new JSObject();
                res.put("installerLaunched", launched);
                res.put("needsUnknownSourcesPermission", !launched);
                call.resolve(res);
            } catch (Exception ex) {
                call.reject("Failed to open Android installer: " + ex.getMessage(), ex);
            }
        });
    }

    private boolean launchInstallerOrRequestPermission(Activity activity, File apkFile) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            boolean canInstall = activity.getPackageManager().canRequestPackageInstalls();
            if (!canInstall) {
                Intent permIntent = new Intent(
                    Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + activity.getPackageName())
                );
                permIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                activity.startActivity(permIntent);
                return false;
            }
        }

        Uri contentUri = FileProvider.getUriForFile(
            activity,
            activity.getPackageName() + ".fileprovider",
            apkFile
        );

        Intent installIntent = new Intent(Intent.ACTION_VIEW);
        installIntent.setDataAndType(contentUri, "application/vnd.android.package-archive");
        installIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        installIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        activity.startActivity(installIntent);
        return true;
    }

    private void emitProgress(int progress, long bytesDownloaded, long totalBytes, String status) {
        JSObject data = new JSObject();
        data.put("progress", progress);
        data.put("bytesDownloaded", bytesDownloaded);
        data.put("totalBytes", totalBytes);
        data.put("status", status);
        notifyListeners("updateDownloadProgress", data);
    }

    private String sanitizeApkFileName(String raw) {
        String base = (raw == null || raw.trim().isEmpty())
            ? "The-Constitution-and-Law-update.apk"
            : raw.trim().replaceAll("[^a-zA-Z0-9._-]", "_");
        if (!base.endsWith(".apk")) {
            base = base + ".apk";
        }
        return base;
    }

    private boolean isValidApkZipHeader(File file) {
        if (!file.exists() || file.length() < 1024) return false;
        try (FileInputStream fis = new FileInputStream(file)) {
            byte[] header = new byte[4];
            if (fis.read(header) != 4) return false;
            return header[0] == 0x50 && header[1] == 0x4B && header[2] == 0x03 && header[3] == 0x04;
        } catch (Exception ignored) {
            return false;
        }
    }

    private boolean isTrustedUpdateUrl(String rawUrl) {
        if (rawUrl == null || rawUrl.isEmpty() || rawUrl.contains("..")) return false;
        try {
            URL parsed = new URL(rawUrl);
            if (!"https".equalsIgnoreCase(parsed.getProtocol())) return false;
            String host = parsed.getHost();
            if (host == null || host.isEmpty()) return false;
            String lowerHost = host.toLowerCase(java.util.Locale.US);
            if ("localhost".equals(lowerHost) || lowerHost.matches("^\\d+\\.\\d+\\.\\d+\\.\\d+$") || lowerHost.contains(":")) {
                return false;
            }
            for (String suffix : TRUSTED_HOST_SUFFIXES) {
                if (lowerHost.endsWith(suffix) && lowerHost.length() > suffix.length()) {
                    return true;
                }
            }
            return false;
        } catch (Exception ignored) {
            return false;
        }
    }

    private HttpURLConnection openTrustedHttpsConnection(String initialUrl) throws Exception {
        String currentUrl = initialUrl;
        for (int hops = 0; hops <= MAX_REDIRECTS; hops++) {
            if (!isTrustedUpdateUrl(currentUrl)) {
                throw new SecurityException("Blocked redirect to untrusted host.");
            }
            URL url = new URL(currentUrl);
            HttpURLConnection conn = (HttpURLConnection) url.openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(20_000);
            conn.setReadTimeout(90_000);
            conn.setRequestProperty("Cache-Control", "no-cache");

            int code = conn.getResponseCode();
            if (code == HttpURLConnection.HTTP_MOVED_PERM
                || code == HttpURLConnection.HTTP_MOVED_TEMP
                || code == HttpURLConnection.HTTP_SEE_OTHER
                || code == 307
                || code == 308) {
                String location = conn.getHeaderField("Location");
                conn.disconnect();
                if (location == null || location.trim().isEmpty()) {
                    throw new IllegalStateException("Redirect missing Location header.");
                }
                URL nextUrl = new URL(url, location.trim());
                currentUrl = nextUrl.toString();
                continue;
            }
            return conn;
        }
        throw new IllegalStateException("Too many redirects while downloading update.");
    }
}
