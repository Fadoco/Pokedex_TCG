package com.pokedextcg.app;

import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.activity.result.ActivityResult;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import javax.net.ssl.HttpsURLConnection;

@CapacitorPlugin(name = "AndroidApkUpdater")
public class AndroidApkUpdaterPlugin extends Plugin {

    private static final String APK_MIME_TYPE = "application/vnd.android.package-archive";
    private static final String APK_FILE_NAME = "carddex-update.apk";
    private static final long MAX_APK_SIZE_BYTES = 100L * 1024L * 1024L;
    private static final Pattern OFFICIAL_APK_URL = Pattern.compile(
        "^https://github\\.com/Fadoco/Pokedex_TCG/releases/download/carddex-build-([1-9][0-9]*)/carddex\\.apk$"
    );
    private final ExecutorService downloadExecutor = Executors.newSingleThreadExecutor();

    @PluginMethod
    public void downloadAndInstall(PluginCall call) {
        String url = call.getString("url");
        Integer versionCode = call.getInt("versionCode");
        String sha256 = call.getString("sha256");
        if (url == null || versionCode == null || versionCode < 1 || !isOfficialUrl(url, versionCode)) {
            call.reject("O endereço ou a versão do APK oficial são inválidos.");
            return;
        }
        if (!ApkChecksum.isValidFormat(sha256)) {
            call.reject("O SHA-256 do APK oficial é inválido.");
            return;
        }

        try {
            downloadExecutor.execute(() -> {
                try {
                    File apkFile = downloadApk(url, versionCode, sha256);
                    if (getActivity() == null) {
                        call.reject("O CardDex foi fechado antes de abrir o instalador.");
                        return;
                    }
                    getActivity().runOnUiThread(() -> requestInstall(call, apkFile));
                } catch (IOException error) {
                    call.reject(error.getMessage(), error);
                }
            });
        } catch (RejectedExecutionException error) {
            call.reject("Não foi possível iniciar o download da atualização.", error);
        }
    }

    @ActivityCallback
    private void onInstallPermissionResult(PluginCall call, ActivityResult result) {
        if (!getContext().getPackageManager().canRequestPackageInstalls()) {
            call.reject("Permita que o CardDex instale este APK nas configurações do Android.");
            return;
        }

        File apkFile = new File(new File(getContext().getCacheDir(), "updates"), APK_FILE_NAME);
        Integer versionCode = call.getInt("versionCode");
        try {
            if (versionCode == null) throw new IOException("A versão do APK baixado é inválida.");
            validateApk(apkFile, versionCode);
            launchInstaller(call, apkFile);
        } catch (IOException error) {
            call.reject(error.getMessage(), error);
        }
    }

    private File downloadApk(String url, int expectedVersionCode, String expectedSha256) throws IOException {
        File updateDirectory = new File(getContext().getCacheDir(), "updates");
        if (!updateDirectory.isDirectory() && !updateDirectory.mkdirs()) {
            throw new IOException("Não foi possível preparar o armazenamento temporário para a atualização.");
        }

        File temporaryFile = new File(updateDirectory, APK_FILE_NAME + ".part");
        File apkFile = new File(updateDirectory, APK_FILE_NAME);
        HttpURLConnection connection = null;
        try {
            connection = (HttpsURLConnection) new URL(url).openConnection();
            connection.setInstanceFollowRedirects(true);
            connection.setConnectTimeout(20_000);
            connection.setReadTimeout(60_000);
            connection.setUseCaches(false);
            connection.setRequestProperty("Accept", APK_MIME_TYPE + ", application/octet-stream");

            int responseCode = connection.getResponseCode();
            if (responseCode != HttpURLConnection.HTTP_OK) {
                throw new IOException("Não foi possível baixar o APK oficial (HTTP " + responseCode + ").");
            }
            long contentLength = connection.getContentLengthLong();
            if (contentLength > MAX_APK_SIZE_BYTES) {
                throw new IOException("O APK excede o tamanho máximo permitido para atualização.");
            }

            long downloadedBytes = 0;
            MessageDigest digest = createSha256Digest();
            try (
                InputStream input = new BufferedInputStream(connection.getInputStream());
                BufferedOutputStream output = new BufferedOutputStream(new FileOutputStream(temporaryFile))
            ) {
                byte[] buffer = new byte[16 * 1024];
                int bytesRead;
                while ((bytesRead = input.read(buffer)) != -1) {
                    downloadedBytes += bytesRead;
                    if (downloadedBytes > MAX_APK_SIZE_BYTES) {
                        throw new IOException("O APK excede o tamanho máximo permitido para atualização.");
                    }
                    digest.update(buffer, 0, bytesRead);
                    output.write(buffer, 0, bytesRead);
                }
            }

            if (!ApkChecksum.matches(digest.digest(), expectedSha256)) {
                throw new IOException("O SHA-256 do APK baixado não corresponde à publicação oficial.");
            }
            validateApk(temporaryFile, expectedVersionCode);
            if (apkFile.exists() && !apkFile.delete()) {
                throw new IOException("Não foi possível substituir o APK temporário anterior.");
            }
            if (!temporaryFile.renameTo(apkFile)) {
                throw new IOException("Não foi possível preparar o APK para instalação.");
            }
            return apkFile;
        } catch (IOException error) {
            temporaryFile.delete();
            throw error;
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    private MessageDigest createSha256Digest() throws IOException {
        try {
            return MessageDigest.getInstance("SHA-256");
        } catch (NoSuchAlgorithmException error) {
            throw new IOException("Não foi possível verificar a integridade do APK.", error);
        }
    }

    private void validateApk(File apkFile, int expectedVersionCode) throws IOException {
        if (!apkFile.isFile() || apkFile.length() == 0 || apkFile.length() > MAX_APK_SIZE_BYTES) {
            throw new IOException("O download do APK oficial está incompleto ou inválido.");
        }

        PackageInfo packageInfo = getContext().getPackageManager().getPackageArchiveInfo(apkFile.getAbsolutePath(), 0);
        if (packageInfo == null || !getContext().getPackageName().equals(packageInfo.packageName)) {
            throw new IOException("O arquivo baixado não é um APK do CardDex.");
        }

        long downloadedVersionCode = versionCode(packageInfo);
        PackageInfo installedPackage;
        try {
            installedPackage = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0);
        } catch (PackageManager.NameNotFoundException error) {
            throw new IOException("Não foi possível confirmar a versão instalada do CardDex.", error);
        }
        if (downloadedVersionCode != expectedVersionCode || downloadedVersionCode <= versionCode(installedPackage)) {
            throw new IOException("A versão do APK baixado não corresponde à atualização publicada.");
        }
    }

    private long versionCode(PackageInfo packageInfo) {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
            ? packageInfo.getLongVersionCode()
            : packageInfo.versionCode;
    }

    private void requestInstall(PluginCall call, File apkFile) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            && !getContext().getPackageManager().canRequestPackageInstalls()) {
            Intent permissionIntent = new Intent(
                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:" + getContext().getPackageName())
            );
            startActivityForResult(call, permissionIntent, "onInstallPermissionResult");
            return;
        }

        launchInstaller(call, apkFile);
    }

    private void launchInstaller(PluginCall call, File apkFile) {
        try {
            Uri apkUri = FileProvider.getUriForFile(
                getContext(),
                getContext().getPackageName() + ".fileprovider",
                apkFile
            );
            Intent installIntent = new Intent(Intent.ACTION_INSTALL_PACKAGE);
            installIntent.setDataAndType(apkUri, APK_MIME_TYPE);
            installIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            getActivity().startActivity(installIntent);
            JSObject result = new JSObject();
            result.put("status", "installer-opened");
            call.resolve(result);
        } catch (Exception error) {
            call.reject("Não foi possível abrir o instalador do Android.", error);
        }
    }

    private boolean isOfficialUrl(String url, int versionCode) {
        Matcher matcher = OFFICIAL_APK_URL.matcher(url);
        if (!matcher.matches()) return false;
        try {
            return Integer.parseInt(matcher.group(1)) == versionCode;
        } catch (NumberFormatException error) {
            return false;
        }
    }

    @Override
    protected void handleOnDestroy() {
        downloadExecutor.shutdownNow();
    }
}
