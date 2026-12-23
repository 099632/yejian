package com.yejian.app;

import android.app.Activity;
import android.app.DownloadManager;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.content.ContentValues;
import android.content.pm.PackageManager;
import android.Manifest;
import android.net.Uri;
import android.database.Cursor;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import java.io.InputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.io.RandomAccessFile;
import java.util.Arrays;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.provider.MediaStore;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.DownloadListener;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.MimeTypeMap;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

public class MainActivity extends Activity {
    private static final int FILE_CHOOSER = 1001;
    private static final int SAVE_DOCUMENT = 1002;
    private static final int AUDIO_PERMISSION = 1003;
    /** 单次导出上限；页面里的完整备份上限是 256 MB，这里留一倍余量。 */
    private static final long MAX_DOWNLOAD_BYTES = 512L * 1024 * 1024;
    // A reserved HTTPS origin for APK assets. No DNS fallback is allowed.
    private static final String HOME_HOST = "appassets.androidplatform.net";

    private static final String PREFS_NAME = "yejian";
    private static final String PREF_THEME = "theme";
    private static final String PREF_STATUS_COLOR = "status-bar-color";
    /** 状态栏/窗口底色的兜底颜色（网页首帧会下发实际配色）。 */
    private static final int THEME_BG_LIGHT = 0xFFFFFFFF;
    private static final int THEME_BG_DARK = 0xFF151517;

    /** APK 依赖系统 WebView；内核低于这个 Chromium 大版本时页面会解析失败白屏，先给提示。 */
    private static final int MIN_WEBVIEW_MAJOR = 64;
    private WebView webView;
    private ValueCallback<Uri[]> filePathCallback;
    private File sharedZip;
    private String sharedZipName = "shared-import.zip";
    private volatile boolean sharedReady = false;
    private boolean pageFinished = false;
    /** 麦克风：同一时间只处理一个 WebView 权限请求，授权结果回来后再 grant/deny。 */
    private PermissionRequest pendingPermissionRequest;
    private boolean audioPermissionRequested = false;
    /** 导出：网页把 blob 分块写进缓存文件，收完后落到系统「下载」。 */
    private final Map<Integer, SaveTask> saveTasks = new HashMap<>();
    private final AtomicInteger saveToken = new AtomicInteger(0);
    private File pendingSaveFile;
    private String pendingSaveName;
    /** 首屏加载超时后，提供不依赖 WebView 的原生重试入口。 */
    private final Handler uiHandler = new Handler(Looper.getMainLooper());
    private Runnable loadWatchdog;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        int launchBackground = appThemeDark() ? THEME_BG_DARK : THEME_BG_LIGHT;
        getWindow().setBackgroundDrawable(new ColorDrawable(launchBackground));
        applyStatusBarTheme();
        webView = new WebView(this);
        webView.setLayoutParams(new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setSupportZoom(false);
        settings.setUserAgentString(settings.getUserAgentString() + " YeJianApp");
        webView.setBackgroundColor(launchBackground);
        webView.addJavascriptInterface(new ShareBridge(), "YeJianAndroid");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String url) {
                // The load event can fire for an empty document. Keep the native deadline
                // until React has visible content and the renderer has committed a frame.
                if (loadWatchdog != null && view == webView && url != null && url.equals(view.getUrl())) {
                    checkFirstFrame(view, loadWatchdog, url);
                }
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (request.isForMainFrame() && isLocalHome(uri)) {
                    return false;
                }
                // Links may open in a separate browser, never in the bridge-enabled WebView.
                if (request.isForMainFrame() && request.hasGesture() && !isLocalOrigin(uri)
                        && "https".equals(uri.getScheme()) && uri.getHost() != null) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, uri));
                    } catch (ActivityNotFoundException ignored) {}
                }
                return true;
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (request.isForMainFrame() && !isLocalHome(uri)) {
                    return notFound();
                }
                if (isLocalOrigin(uri)) {
                    return "GET".equals(request.getMethod()) ? serveLocalAsset(uri) : notFound();
                }
                // External subresource requests include the user's configured model API.
                return null;
            }

            /** 渲染进程被系统回收（内存不足等）时重建，避免整页白屏。 */
            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    Toast.makeText(MainActivity.this, "页面进程被系统回收，正在恢复…", Toast.LENGTH_SHORT).show();
                    cancelWatchdog();
                    if (webView != null) {
                        webView.destroy();
                        webView = null;
                    }
                    recreate();
                    return true;
                }
                return super.onRenderProcessGone(view, detail);
            }
        });
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                             FileChooserParams params) {
                if (filePathCallback != null) {
                    filePathCallback.onReceiveValue(null);
                }
                filePathCallback = callback;
                Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("*/*");
                intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                try {
                    startActivityForResult(Intent.createChooser(intent, "选择文件"), FILE_CHOOSER);
                } catch (ActivityNotFoundException error) {
                    filePathCallback = null;
                    return false;
                }
                return true;
            }

            @Override
            public void onPermissionRequest(PermissionRequest request) {
                // 只放行麦克风（语音输入），摄像头和其他能力一律拒绝。
                if (!isLocalOrigin(request.getOrigin()) || !hasAudioCapture(request.getResources())) {
                    request.deny();
                    return;
                }
                if (checkSelfPermission(Manifest.permission.RECORD_AUDIO)
                        == PackageManager.PERMISSION_GRANTED) {
                    request.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
                    return;
                }
                if (audioPermissionRequested || pendingPermissionRequest != null) {
                    request.deny();
                    return;
                }
                pendingPermissionRequest = request;
                audioPermissionRequested = true;
                requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, AUDIO_PERMISSION);
            }
        });
        webView.setDownloadListener(new DownloadListener() {
            @Override
            public void onDownloadStart(String url, String userAgent, String disposition,
                                        String mimeType, long length) {
                if (url.startsWith("blob:")) {
                    // 新版页面会先走下载桥把 blob 存进「下载」；这里只兜底旧缓存页面。
                    Toast.makeText(MainActivity.this, "导出由页面处理，若没有开始保存请更新夜笺", Toast.LENGTH_LONG).show();
                    return;
                }
                try {
                    DownloadManager.Request request = new DownloadManager.Request(Uri.parse(url));
                    request.addRequestHeader("User-Agent", userAgent);
                    request.setMimeType(mimeType);
                    request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                    request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS,
                            android.webkit.URLUtil.guessFileName(url, disposition, mimeType));
                    DownloadManager manager = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
                    manager.enqueue(request);
                    Toast.makeText(MainActivity.this, "已开始下载", Toast.LENGTH_SHORT).show();
                } catch (Exception error) {
                    Toast.makeText(MainActivity.this, "下载失败：" + error.getMessage(), Toast.LENGTH_LONG).show();
                }
            }
        });

        final int webViewMajor = webViewMajorVersion();
        if (webViewMajor < MIN_WEBVIEW_MAJOR) {
            // 内核过旧时直接加载会白屏，先给可操作提示。
            showWebViewTooOld(webViewMajor);
        } else {
            setContentView(webView);
            loadHomePage();
        }
        handleShareIntent(getIntent());
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) {
            applyStatusBarColor(0);
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleShareIntent(intent);
    }

    private void handleShareIntent(Intent intent) {
        if (intent == null) {
            return;
        }
        Uri uri = null;
        if (Intent.ACTION_SEND.equals(intent.getAction())) {
            uri = intent.getParcelableExtra(Intent.EXTRA_STREAM);
        } else if (Intent.ACTION_VIEW.equals(intent.getAction())) {
            uri = intent.getData();
        }
        if (uri == null || !"content".equals(uri.getScheme())) {
            return;
        }
        final Uri source = uri;
        sharedReady = false;
        new Thread(() -> {
            try {
                String name = queryName(source);
                if (name != null && name.toLowerCase().endsWith(".zip")) {
                    sharedZipName = name;
                }
                File target = new File(getCacheDir(), "shared-import.zip");
                try (InputStream input = getContentResolver().openInputStream(source);
                     FileOutputStream output = new FileOutputStream(target)) {
                    if (input == null) {
                        throw new Exception("无法读取分享文件");
                    }
                    byte[] buffer = new byte[1024 * 1024];
                    int read;
                    while ((read = input.read(buffer)) != -1) {
                        output.write(buffer, 0, read);
                    }
                }
                sharedZip = target;
                sharedReady = true;
                runOnUiThread(() -> {
                    if (pageFinished) {
                        notifySharedReady();
                    }
                    Toast.makeText(MainActivity.this, "已收到分享的 ZIP，正在准备导入", Toast.LENGTH_SHORT).show();
                });
            } catch (Exception error) {
                runOnUiThread(() -> Toast.makeText(MainActivity.this,
                        "分享文件读取失败：" + error.getMessage(), Toast.LENGTH_LONG).show());
            }
        }).start();
    }

    private String queryName(Uri uri) {
        try (Cursor cursor = getContentResolver().query(uri, new String[]{OpenableColumns.DISPLAY_NAME},
                null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                int index = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (index >= 0) {
                    return cursor.getString(index);
                }
            }
        } catch (Exception ignored) {
        }
        return null;
    }

    /** 原生窗口先按系统深浅色铺底，网页加载前也不要用纯白闪屏。 */
    /** App 内选择的主题（dark/light/system）+ 系统深浅，决定原生底色。 */
    private boolean appThemeDark() {
        String pref = getSharedPreferences(PREFS_NAME, MODE_PRIVATE).getString(PREF_THEME, "system");
        if ("dark".equals(pref)) {
            return true;
        }
        if ("light".equals(pref)) {
            return false;
        }
        return isSystemDark();
    }

    /** 把 "#rrggbb"/"rgb(r,g,b)"/"rgba(...)" 解析成 ARGB；解析失败返回 0。 */
    private static int parseCssColor(String value) {
        if (value == null) {
            return 0;
        }
        String text = value.trim().toLowerCase();
        try {
            if (text.startsWith("#")) {
                String hex = text.substring(1);
                if (hex.length() == 3) {
                    hex = "" + hex.charAt(0) + hex.charAt(0) + hex.charAt(1) + hex.charAt(1) + hex.charAt(2) + hex.charAt(2);
                }
                if (hex.length() == 6) {
                    return 0xFF000000 | Integer.parseInt(hex, 16);
                }
                if (hex.length() == 8) {
                    // CSS 是 rrggbbaa，Java 是 aarrggbb
                    long argb = Long.parseLong(hex.substring(6, 8), 16) << 24
                            | Long.parseLong(hex.substring(0, 6), 16);
                    return (int) argb;
                }
                return 0;
            }
            if (text.startsWith("rgb")) {
                int open = text.indexOf('(');
                int close = text.indexOf(')');
                if (open < 0 || close < open) {
                    return 0;
                }
                String[] parts = text.substring(open + 1, close).split(",");
                int r = Math.round(Float.parseFloat(parts[0].trim()));
                int g = Math.round(Float.parseFloat(parts[1].trim()));
                int b = Math.round(Float.parseFloat(parts[2].trim()));
                int alpha = 255;
                if (parts.length >= 4) {
                    alpha = Math.round(Float.parseFloat(parts[3].trim()) * 255);
                }
                return (alpha << 24) | (r << 16) | (g << 8) | b;
            }
        } catch (Exception ignored) {
            // 解析失败用兜底色
        }
        return 0;
    }

    /**
     * 状态栏和页面背景同色：不再固定品牌蓝，浅色用暗色图标、深色用亮色图标。
     * 颜色由网页首帧计算后通过 setStatusBarColor 下发（经典版有多种配色）；没有下发时按主题兜底。
     */
    private void applyStatusBarTheme() {
        applyStatusBarColor(0);
    }

    private void applyStatusBarColor(int color) {
        applyStatusBarColor(color, true);
    }

    private void applyStatusBarColor(int color, boolean persist) {
        int resolved = color;
        if (resolved == 0) {
            resolved = parseCssColor(getSharedPreferences(PREFS_NAME, MODE_PRIVATE)
                    .getString(PREF_STATUS_COLOR, null));
        }
        if (resolved == 0) {
            resolved = appThemeDark() ? THEME_BG_DARK : THEME_BG_LIGHT;
        }
        getWindow().setBackgroundDrawable(new ColorDrawable(resolved));
        getWindow().setStatusBarColor(resolved);
        boolean lightIcons = luminance(resolved) > 0.6;
        View decor = getWindow().getDecorView();
        int flags = decor.getSystemUiVisibility();
        if (lightIcons) {
            flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
        } else {
            flags &= ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
        }
        decor.setSystemUiVisibility(flags);
        if (webView != null) {
            webView.setBackgroundColor(resolved);
        }
    }

    private static double luminance(int color) {
        double r = Color.red(color) / 255.0;
        double g = Color.green(color) / 255.0;
        double b = Color.blue(color) / 255.0;
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    }

    private boolean isSystemDark() {
        int mode = getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK;
        return mode == Configuration.UI_MODE_NIGHT_YES;
    }

    private static boolean isLocalOrigin(Uri uri) {
        return uri != null && "https".equals(uri.getScheme())
                && HOME_HOST.equals(uri.getEncodedAuthority());
    }

    private static boolean isLocalHome(Uri uri) {
        return isLocalOrigin(uri) && ("/".equals(uri.getPath()) || "/index.html".equals(uri.getPath()));
    }

    private void loadHomePage() {
        cancelWatchdog();
        pageFinished = false;
        setContentView(webView);
        webView.setVisibility(View.VISIBLE);
        webView.loadUrl("https://" + HOME_HOST + "/?local=1");
        startWatchdog();
    }

    private void checkFirstFrame(final WebView view, final Runnable deadline, final String url) {
        if (deadline != loadWatchdog || view != webView || !url.equals(view.getUrl())) return;
        String probe = "(function(){var r=document.getElementById('root');"
                + "return !!(r && r.childElementCount && r.clientWidth && r.clientHeight"
                + " && r.innerText.trim().length && !document.getElementById('__yejian_boot_guard'));})()";
        view.evaluateJavascript(probe, result -> {
            if (deadline != loadWatchdog || view != webView || !url.equals(view.getUrl())) return;
            if (!"true".equals(result)) {
                uiHandler.postDelayed(() -> checkFirstFrame(view, deadline, url), 300);
                return;
            }
            view.postVisualStateCallback(0, new WebView.VisualStateCallback() {
                @Override public void onComplete(long requestId) {
                    if (deadline != loadWatchdog || view != webView || !url.equals(view.getUrl())) return;
                    cancelWatchdog();
                    pageFinished = true;
                    injectDownloadBridge(view);
                    if (sharedReady) notifySharedReady();
                }
            });
        });
    }

    private void startWatchdog() {
        cancelWatchdog();
        loadWatchdog = () -> {
            loadWatchdog = null;
            if (!pageFinished) showNativeRecovery();
        };
        uiHandler.postDelayed(loadWatchdog, 10000);
    }

    private void cancelWatchdog() {
        if (loadWatchdog != null) {
            uiHandler.removeCallbacks(loadWatchdog);
            loadWatchdog = null;
        }
    }

    /** 页面加载失败时提供原生重试入口。 */
    private void showNativeRecovery() {
        cancelWatchdog();
        TextView text = new TextView(this);
        text.setText("页面加载失败了\n\n点这里用兼容模式重试（保留本地聊天记录）");
        text.setGravity(Gravity.CENTER);
        text.setTextSize(16);
        text.setPadding(48, 48, 48, 48);
        text.setTextColor(isSystemDark() ? 0xFFECECF1 : 0xFF1B1D21);
        text.setBackgroundColor(isSystemDark() ? 0xFF16181C : 0xFFF7F8FA);
        text.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                pageFinished = false;
                // Retry with software rendering without touching site data.
                webView.setLayerType(View.LAYER_TYPE_SOFTWARE, null);
                loadHomePage();
            }
        });
        setContentView(text);
    }

    /** 读取系统 WebView 的 Chromium 大版本；解析失败返回 Integer.MAX_VALUE，不误拦。 */
    private int webViewMajorVersion() {
        try {
            String userAgent = WebSettings.getDefaultUserAgent(this);
            java.util.regex.Matcher matcher = java.util.regex.Pattern.compile("Chrome/(\\d+)").matcher(userAgent);
            if (matcher.find()) {
                return Integer.parseInt(matcher.group(1));
            }
        } catch (Exception ignored) {
        }
        return Integer.MAX_VALUE;
    }

    /** 内核过旧时提醒用户更新。 */
    private void showWebViewTooOld(final int major) {
        cancelWatchdog();
        final int background = isSystemDark() ? 0xFF16181C : 0xFFF7F8FA;
        final int foreground = isSystemDark() ? 0xFFECECF1 : 0xFF1B1D21;

        ScrollView scroll = new ScrollView(this);
        scroll.setBackgroundColor(background);
        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        layout.setPadding(40, 40, 40, 40);

        TextView title = new TextView(this);
        title.setText("系统 WebView 版本太旧");
        title.setTextSize(20);
        title.setTextColor(foreground);
        title.setGravity(Gravity.CENTER);
        layout.addView(title);

        TextView message = new TextView(this);
        message.setText("检测到当前系统 WebView 内核为 Chromium " + major
                + "，夜笺需要 64 及以上才能正常显示。\n\n"
                + "请先更新系统 WebView 组件，再重新打开夜笺。");
        message.setTextSize(14);
        message.setTextColor(foreground);
        message.setLineSpacing(8, 1);
        message.setPadding(0, 24, 0, 32);
        layout.addView(message);

        Button retry = new Button(this);
        retry.setText("仍然尝试加载");
        retry.setOnClickListener(v -> {
            setContentView(webView);
            loadHomePage();
        });
        layout.addView(retry);

        scroll.addView(layout);
        setContentView(scroll);
    }

    private static WebResourceResponse notFound() {
        return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", null, null);
    }

    private WebResourceResponse serveLocalAsset(Uri uri) {
        String path = uri.getPath();
        if ("/".equals(path)) path = "/index.html";
        if (path == null || !path.startsWith("/") || path.contains("..") || path.contains("\\")) {
            return notFound();
        }
        try {
            String extension = MimeTypeMap.getFileExtensionFromUrl(path);
            String mime = MimeTypeMap.getSingleton().getMimeTypeFromExtension(extension);
            if (path.endsWith(".js")) mime = "application/javascript";
            if (path.endsWith(".json")) mime = "application/json";
            if (path.endsWith(".webmanifest")) mime = "application/manifest+json";
            if (mime == null) mime = "application/octet-stream";
            Map<String, String> headers = new HashMap<>();
            // Only the bundled scripts may reach the native bridge. The build extracts
            // inline scripts into separate assets, so no unsafe-inline scripts are needed.
            headers.put("Content-Security-Policy", "script-src 'self'; frame-src 'none'; "
                    + "object-src 'none'; base-uri 'none'; form-action 'none'; worker-src 'self' blob:");
            headers.put("X-Content-Type-Options", "nosniff");
            headers.put("Cache-Control", "no-store");
            return new WebResourceResponse(mime, "UTF-8", 200, "OK", headers, getAssets().open("www" + path));
        } catch (IOException missing) {
            return notFound();
        }
    }

    /** 页面里的 blob 导出/备份：拦下 <a download> 的 blob 链接，分块交给原生写文件。 */
    private void injectDownloadBridge(WebView view) {
        view.evaluateJavascript(DOWNLOAD_BRIDGE_SCRIPT, null);
    }

    private static boolean hasAudioCapture(String[] resources) {
        if (resources == null) {
            return false;
        }
        for (String resource : resources) {
            if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource)) {
                return true;
            }
        }
        return false;
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        if (requestCode == AUDIO_PERMISSION) {
            audioPermissionRequested = false;
            PermissionRequest pending = pendingPermissionRequest;
            pendingPermissionRequest = null;
            if (pending != null) {
                if (grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
                    pending.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
                } else {
                    pending.deny();
                }
            }
            return;
        }
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
    }

    private static String sanitizeFileName(String name) {
        String cleaned = name == null ? "" : name.trim();
        cleaned = cleaned.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "_");
        if (cleaned.isEmpty()) {
            cleaned = "夜笺导出";
        }
        if (cleaned.length() > 80) {
            cleaned = cleaned.substring(0, 80);
        }
        return cleaned;
    }

    private static String mimeOf(String name) {
        String lower = name == null ? "" : name.toLowerCase(java.util.Locale.ROOT);
        if (lower.endsWith(".zip")) {
            return "application/zip";
        }
        if (lower.endsWith(".json")) {
            return "application/json";
        }
        if (lower.endsWith(".txt")) {
            return "text/plain";
        }
        return "application/octet-stream";
    }

    private void copyFile(File source, OutputStream output) throws IOException {
        try (InputStream input = new FileInputStream(source)) {
            byte[] buffer = new byte[1024 * 1024];
            int read;
            while ((read = input.read(buffer)) != -1) {
                output.write(buffer, 0, read);
            }
        }
    }

    private void closeQuietly(FileOutputStream output) {
        try {
            output.close();
        } catch (Exception ignored) {
        }
    }

    private void toastOnUi(String message) {
        runOnUiThread(() -> Toast.makeText(MainActivity.this, message, Toast.LENGTH_LONG).show());
    }

    /** Android 10+ 直接写公共「下载/夜笺」；更旧系统走系统保存对话框（minSdk 24 兼容）。 */
    private void saveDownload(SaveTask task) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            try {
                ContentValues values = new ContentValues();
                values.put(MediaStore.MediaColumns.DISPLAY_NAME, task.name);
                values.put(MediaStore.MediaColumns.MIME_TYPE, mimeOf(task.name));
                values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/夜笺");
                values.put(MediaStore.MediaColumns.IS_PENDING, 1);
                Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                if (uri == null) {
                    throw new IOException("无法创建下载条目");
                }
                try (OutputStream output = getContentResolver().openOutputStream(uri)) {
                    if (output == null) {
                        throw new IOException("无法写入下载文件");
                    }
                    copyFile(task.file, output);
                }
                ContentValues done = new ContentValues();
                done.put(MediaStore.MediaColumns.IS_PENDING, 0);
                getContentResolver().update(uri, done, null, null);
                //noinspection ResultOfMethodCallIgnored
                task.file.delete();
                toastOnUi("已保存到「下载/夜笺」：" + task.name);
                return;
            } catch (Exception ignored) {
                // 走下面的系统保存对话框，至少让用户拿到文件。
            }
        }
        final File file = task.file;
        final String name = task.name;
        runOnUiThread(() -> {
            pendingSaveFile = file;
            pendingSaveName = name;
            Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType(mimeOf(name));
            intent.putExtra(Intent.EXTRA_TITLE, name);
            try {
                startActivityForResult(intent, SAVE_DOCUMENT);
            } catch (Exception error) {
                pendingSaveFile = null;
                pendingSaveName = null;
                //noinspection ResultOfMethodCallIgnored
                file.delete();
                toastOnUi("保存失败：" + error.getMessage());
            }
        });
    }

    private void finishSaveToDocument(int resultCode, Intent data) {
        final File file = pendingSaveFile;
        final String name = pendingSaveName;
        pendingSaveFile = null;
        pendingSaveName = null;
        if (file == null) {
            return;
        }
        if (resultCode != RESULT_OK || data == null || data.getData() == null) {
            //noinspection ResultOfMethodCallIgnored
            file.delete();
            toastOnUi("已取消保存");
            return;
        }
        final Uri target = data.getData();
        new Thread(() -> {
            try (OutputStream output = getContentResolver().openOutputStream(target)) {
                if (output == null) {
                    throw new IOException("无法写入文件");
                }
                copyFile(file, output);
                toastOnUi("已保存：" + name);
            } catch (Exception error) {
                toastOnUi("保存失败：" + error.getMessage());
            } finally {
                //noinspection ResultOfMethodCallIgnored
                file.delete();
            }
        }).start();
    }

    private static final class SaveTask {
        final File file;
        final String name;
        final FileOutputStream output;
        long written;

        SaveTask(File file, String name, FileOutputStream output) {
            this.file = file;
            this.name = name;
            this.output = output;
        }
    }

    /** 注入到页面：拦截 <a download> 的 blob 地址，按 3 MB 分块交给原生写文件。 */
    private static final String DOWNLOAD_BRIDGE_SCRIPT = """
        (function () {
          if (window.__yejianSaveInstalled) return;
          window.__yejianSaveInstalled = true;
          var CHUNK = 3 * 1024 * 1024;
          var MAX = 512 * 1024 * 1024;

          function bytesToBase64(bytes) {
            var text = '';
            for (var i = 0; i < bytes.length; i += 0x8000) {
              text += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
            }
            return btoa(text);
          }

          function guessName(anchor) {
            var name = anchor.getAttribute('download') || '';
            if (!name) {
              var stamp = new Date().toISOString().replace(/[:.]/g, '-');
              name = '夜笺导出-' + stamp;
            }
            return name;
          }

          function save(url, name) {
            if (!url || url.indexOf('blob:') !== 0) return false;
            if (!window.YeJianAndroid || typeof window.YeJianAndroid.beginDownload !== 'function') return false;
            var token = -1;
            try {
              token = window.YeJianAndroid.beginDownload(name, '');
            } catch (error) {
              return false;
            }
            if (token < 0) return false;
            var failed = false;
            function fail() {
              if (failed) return;
              failed = true;
              try {
                window.YeJianAndroid.abortDownload(token);
              } catch (error) {
              }
            }
            fetch(url).then(function (response) {
              return response.blob();
            }).then(function (blob) {
              if (blob.size > MAX) throw new Error('too large');
              var offset = 0;
              function step() {
                if (offset >= blob.size) {
                  window.YeJianAndroid.endDownload(token);
                  return null;
                }
                var end = Math.min(offset + CHUNK, blob.size);
                return blob.slice(offset, end).arrayBuffer().then(function (buffer) {
                  if (failed) return null;
                  var ok = window.YeJianAndroid.writeChunk(token, bytesToBase64(new Uint8Array(buffer)));
                  if (!ok) throw new Error('write failed');
                  offset = end;
                  return step();
                });
              }
              return step();
            }).catch(fail);
            return true;
          }

          window.__yejianSaveBlob = function (url, name) {
            return save(url, name);
          };

          var originalClick = HTMLAnchorElement.prototype.click;
          HTMLAnchorElement.prototype.click = function () {
            try {
              if (this.href && this.href.indexOf('blob:') === 0 && save(this.href, guessName(this))) return;
            } catch (error) {
            }
            return originalClick.apply(this, arguments);
          };

          document.addEventListener('click', function (event) {
            var target = event.target;
            if (!target || !target.closest) return;
            var anchor = target.closest('a[href^="blob:"]');
            if (!anchor) return;
            if (save(anchor.href, guessName(anchor))) {
              event.preventDefault();
              event.stopPropagation();
            }
          }, true);
        })();
        """;

    private void notifySharedReady() {
        webView.evaluateJavascript("window.dispatchEvent(new Event('yejian-shared-file'))", null);
    }

    /** 只暴露当前分享进来的 ZIP，不允许网页读取任意文件 */
    private class ShareBridge {

        /** 网页切换主题时调用：记住偏好，网页加载前用兜底底色。 */
        @JavascriptInterface
        public void setThemePreference(String preference) {
            getSharedPreferences(PREFS_NAME, MODE_PRIVATE)
                    .edit()
                    .putString(PREF_THEME, preference == null ? "system" : preference)
                    .apply();
            runOnUiThread(() -> applyStatusBarTheme());
        }

        /** 选区导出/分享：把文字交给系统分享面板（分享到 DeepSeek 等 App）。 */
        @JavascriptInterface
        public boolean shareText(String text) {
            try {
                Intent intent = new Intent(Intent.ACTION_SEND);
                intent.setType("text/plain");
                intent.putExtra(Intent.EXTRA_TEXT, text == null ? "" : text);
                startActivity(Intent.createChooser(intent, "分享"));
                return true;
            } catch (Exception error) {
                return false;
            }
        }

        /** 网页把实际页面背景色下发过来：状态栏、窗口底色跟它一致。 */
        @JavascriptInterface
        public void setStatusBarColor(String value) {
            int color = parseCssColor(value);
            if (color == 0) {
                return;
            }
            getSharedPreferences(PREFS_NAME, MODE_PRIVATE)
                    .edit()
                    .putString(PREF_STATUS_COLOR, value.trim())
                    .apply();
            runOnUiThread(() -> applyStatusBarColor(color, true));
        }

        /** 弹层打开时的压暗色：只应用、不持久化，避免冷启动沿用暗色。 */
        @JavascriptInterface
        public void setStatusBarDim(String value) {
            int color = parseCssColor(value);
            if (color == 0) {
                return;
            }
            runOnUiThread(() -> applyStatusBarColor(color, false));
        }

        @JavascriptInterface
        public boolean isLocalMode() {
            return true;
        }

        @JavascriptInterface
        public boolean hasSharedZip() {
            return sharedReady && sharedZip != null && sharedZip.exists();
        }

        @JavascriptInterface
        public String getSharedName() {
            return sharedZipName;
        }

        @JavascriptInterface
        public long getSharedSize() {
            return sharedZip == null ? 0 : sharedZip.length();
        }

        @JavascriptInterface
        public String readSharedChunk(int offset, int length) {
            if (sharedZip == null) {
                return "";
            }
            try (RandomAccessFile file = new RandomAccessFile(sharedZip, "r")) {
                long size = file.length();
                if (offset < 0 || length <= 0 || offset >= size) {
                    return "";
                }
                int actual = (int) Math.min(length, size - offset);
                byte[] bytes = new byte[actual];
                file.seek(offset);
                file.readFully(bytes);
                return Base64.encodeToString(bytes, Base64.NO_WRAP);
            } catch (Exception error) {
                return "";
            }
        }

        @JavascriptInterface
        public void clearSharedZip() {
            if (sharedZip != null) {
                //noinspection ResultOfMethodCallIgnored
                sharedZip.delete();
            }
            sharedZip = null;
            sharedReady = false;
        }

        /** 开始一次导出：返回 token，失败返回 -1。 */
        @JavascriptInterface
        public int beginDownload(String name, String mime) {
            try {
                File dir = new File(getCacheDir(), "downloads");
                if (!dir.exists() && !dir.mkdirs()) {
                    return -1;
                }
                String safe = sanitizeFileName(name);
                File target = new File(dir, safe);
                if (target.exists()) {
                    target = new File(dir, System.currentTimeMillis() + "-" + safe);
                }
                FileOutputStream output = new FileOutputStream(target);
                int token = saveToken.incrementAndGet();
                synchronized (saveTasks) {
                    saveTasks.put(token, new SaveTask(target, safe, output));
                }
                return token;
            } catch (Exception error) {
                return -1;
            }
        }

        @JavascriptInterface
        public boolean writeChunk(int token, String data) {
            SaveTask task;
            synchronized (saveTasks) {
                task = saveTasks.get(token);
            }
            if (task == null || data == null || data.isEmpty()) {
                return false;
            }
            try {
                byte[] bytes = Base64.decode(data, Base64.DEFAULT);
                if (task.written + bytes.length > MAX_DOWNLOAD_BYTES) {
                    return false;
                }
                task.output.write(bytes);
                task.written += bytes.length;
                return true;
            } catch (Exception error) {
                return false;
            }
        }

        @JavascriptInterface
        public void abortDownload(int token) {
            SaveTask task;
            synchronized (saveTasks) {
                task = saveTasks.remove(token);
            }
            if (task != null) {
                closeQuietly(task.output);
                //noinspection ResultOfMethodCallIgnored
                task.file.delete();
            }
        }

        /* ---------------- 本机自动备份（仅文字，App 私有目录） ---------------- */

        private File backupDir() {
            File dir = new File(getFilesDir(), "backups");
            if (!dir.exists() && !dir.mkdirs()) {
                return null;
            }
            return dir;
        }

        private String safeBackupName(String name) {
            String safe = name == null ? "" : name.replaceAll("[^0-9A-Za-z._-]", "_");
            if (safe.isEmpty() || safe.startsWith(".")) {
                safe = "backup-" + System.currentTimeMillis() + ".json";
            }
            return safe.length() > 96 ? safe.substring(safe.length() - 96) : safe;
        }

        private String escapeJson(String value) {
            StringBuilder out = new StringBuilder(value.length() + 16);
            for (int index = 0; index < value.length(); index++) {
                char ch = value.charAt(index);
                switch (ch) {
                    case '"': out.append("\\\""); break;
                    case '\\': out.append("\\\\"); break;
                    case '\n': out.append("\\n"); break;
                    case '\r': out.append("\\r"); break;
                    case '\t': out.append("\\t"); break;
                    default:
                        if (ch < 0x20) {
                            out.append(String.format("\\u%04x", (int) ch));
                        } else {
                            out.append(ch);
                        }
                }
            }
            return out.toString();
        }

        /** 把一份文本备份写进 App 私有目录（files/backups），WebView 数据被清也不会丢。 */
        @JavascriptInterface
        public boolean saveBackup(String name, String content) {
            File dir = backupDir();
            if (dir == null || content == null) {
                return false;
            }
            File target = new File(dir, safeBackupName(name));
            try (FileOutputStream out = new FileOutputStream(target)) {
                out.write(content.getBytes(StandardCharsets.UTF_8));
                return true;
            } catch (Exception error) {
                return false;
            }
        }

        /** 列出本机备份：[{name,size,at}]，按时间倒序。 */
        @JavascriptInterface
        public String listBackups() {
            File dir = backupDir();
            if (dir == null) {
                return "[]";
            }
            File[] files = dir.listFiles();
            if (files == null) {
                return "[]";
            }
            Arrays.sort(files, (left, right) -> Long.compare(right.lastModified(), left.lastModified()));
            StringBuilder json = new StringBuilder("[");
            boolean first = true;
            for (File file : files) {
                if (!file.isFile()) {
                    continue;
                }
                if (!first) {
                    json.append(',');
                }
                first = false;
                json.append("{\"name\":\"").append(escapeJson(file.getName()))
                        .append("\",\"size\":").append(file.length())
                        .append(",\"at\":").append(file.lastModified()).append('}');
            }
            return json.append(']').toString();
        }

        /** 读取一份本机备份；不存在返回空字符串。 */
        @JavascriptInterface
        public String readBackup(String name) {
            File dir = backupDir();
            if (dir == null) {
                return "";
            }
            File target = new File(dir, safeBackupName(name));
            if (!target.isFile() || target.length() > 24L * 1024 * 1024) {
                return "";
            }
            try (FileInputStream in = new FileInputStream(target)) {
                byte[] data = new byte[(int) target.length()];
                int read = 0;
                while (read < data.length) {
                    int count = in.read(data, read, data.length - read);
                    if (count < 0) {
                        break;
                    }
                    read += count;
                }
                return new String(data, 0, read, StandardCharsets.UTF_8);
            } catch (Exception error) {
                return "";
            }
        }

        @JavascriptInterface
        public boolean deleteBackup(String name) {
            File dir = backupDir();
            if (dir == null) {
                return false;
            }
            File target = new File(dir, safeBackupName(name));
            return target.isFile() && target.delete();
        }


        /** ---------- 原生镜像存储（files/store）：会话级别的写穿副本 ---------- */

        private File storeDir() {
            File dir = new File(getFilesDir(), "store");
            if (!dir.isDirectory() && !dir.mkdirs()) {
                return null;
            }
            return dir;
        }

        private static String safeStoreName(String name) {
            String safe = name == null ? "" : name.replaceAll("[^A-Za-z0-9._-]", "_");
            return safe.contains("..") ? safe.replace("..", "_") : safe;
        }

        /** 原子写入：先写 .tmp 再 rename，避免掉电留下半个文件。 */
        @JavascriptInterface
        public boolean saveStore(String name, String content) {
            File dir = storeDir();
            if (dir == null || content == null) {
                return false;
            }
            File target = new File(dir, safeStoreName(name));
            File tmp = new File(dir, safeStoreName(name) + ".tmp");
            try (FileOutputStream out = new FileOutputStream(tmp)) {
                out.write(content.getBytes(StandardCharsets.UTF_8));
                out.getFD().sync();
            } catch (Exception error) {
                return false;
            }
            if (tmp.renameTo(target)) {
                return true;
            }
            target.delete();
            return tmp.renameTo(target);
        }

        /** 列出镜像文件：[{name,size,at}]。 */
        @JavascriptInterface
        public String listStore() {
            File dir = storeDir();
            if (dir == null) {
                return "[]";
            }
            File[] files = dir.listFiles();
            if (files == null) {
                return "[]";
            }
            Arrays.sort(files, (left, right) -> Long.compare(right.lastModified(), left.lastModified()));
            StringBuilder json = new StringBuilder("[");
            boolean first = true;
            for (File file : files) {
                if (!file.isFile() || file.getName().endsWith(".tmp")) {
                    continue;
                }
                if (!first) {
                    json.append(',');
                }
                first = false;
                json.append("{\"name\":\"").append(escapeJson(file.getName()))
                        .append("\",\"size\":").append(file.length())
                        .append(",\"at\":").append(file.lastModified()).append('}');
            }
            return json.append(']').toString();
        }

        @JavascriptInterface
        public String readStore(String name) {
            File dir = storeDir();
            if (dir == null) {
                return "";
            }
            File target = new File(dir, safeStoreName(name));
            if (!target.isFile() || target.length() > 24L * 1024 * 1024) {
                return "";
            }
            try (FileInputStream in = new FileInputStream(target)) {
                byte[] data = new byte[(int) target.length()];
                int read = 0;
                while (read < data.length) {
                    int count = in.read(data, read, data.length - read);
                    if (count < 0) {
                        break;
                    }
                    read += count;
                }
                return new String(data, 0, read, StandardCharsets.UTF_8);
            } catch (Exception error) {
                return "";
            }
        }

        @JavascriptInterface
        public boolean deleteStore(String name) {
            File dir = storeDir();
            if (dir == null) {
                return false;
            }
            File target = new File(dir, safeStoreName(name));
            return target.isFile() && target.delete();
        }

        @JavascriptInterface
        public boolean clearStore() {
            File dir = storeDir();
            if (dir == null) {
                return false;
            }
            File[] files = dir.listFiles();
            if (files == null) {
                return true;
            }
            boolean ok = true;
            for (File file : files) {
                if (file.isFile()) {
                    ok = file.delete() && ok;
                }
            }
            return ok;
        }
        @JavascriptInterface
        public void endDownload(int token) {
            SaveTask task;
            synchronized (saveTasks) {
                task = saveTasks.remove(token);
            }
            if (task == null) {
                return;
            }
            closeQuietly(task.output);
            if (task.written <= 0) {
                //noinspection ResultOfMethodCallIgnored
                task.file.delete();
                toastOnUi("导出失败：没有内容");
                return;
            }
            new Thread(() -> saveDownload(task)).start();
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == SAVE_DOCUMENT) {
            finishSaveToDocument(resultCode, data);
            return;
        }
        if (requestCode == FILE_CHOOSER) {
            if (filePathCallback == null) {
                return;
            }
            Uri[] results = null;
            if (resultCode == RESULT_OK && data != null) {
                if (data.getClipData() != null) {
                    int count = data.getClipData().getItemCount();
                    results = new Uri[count];
                    for (int i = 0; i < count; i++) {
                        results[i] = data.getClipData().getItemAt(i).getUri();
                    }
                } else if (data.getData() != null) {
                    results = new Uri[]{data.getData()};
                }
            }
            filePathCallback.onReceiveValue(results);
            filePathCallback = null;
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onDestroy() {
        cancelWatchdog();
        synchronized (saveTasks) {
            for (SaveTask task : saveTasks.values()) {
                closeQuietly(task.output);
                //noinspection ResultOfMethodCallIgnored
                task.file.delete();
            }
            saveTasks.clear();
        }
        if (webView != null) {
            webView.removeJavascriptInterface("YeJianAndroid");
            webView.destroy();
        }
        super.onDestroy();
    }
}
