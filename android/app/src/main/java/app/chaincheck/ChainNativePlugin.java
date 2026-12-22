package app.chaincheck;

import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.provider.MediaStore;
import android.util.Log;
import android.webkit.ValueCallback;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileWriter;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONTokener;

/**
 * 链检自己的原生能力。通用能力（打开系统浏览器、分享）走官方插件，
 * 这里只放 Capacitor 标准插件不覆盖的应用特有功能：
 * 版本信息、网页背景色、导出文件到「下载」、读取上次原生崩溃。
 */
@CapacitorPlugin(name = "ChainNative")
public class ChainNativePlugin extends Plugin {

    private static final String TAG = "ChainCheck";
    private final ExecutorService executor = Executors.newSingleThreadExecutor();

    @PluginMethod
    public void info(PluginCall call) {
        String ver = "?";
        try {
            ver = getContext()
                    .getPackageManager()
                    .getPackageInfo(getContext().getPackageName(), 0)
                    .versionName;
        } catch (Exception ignored) {
            // 取不到就保持 "?"
        }
        JSObject ret = new JSObject();
        ret.put("info", "Android " + Build.VERSION.RELEASE + " (API " + Build.VERSION.SDK_INT + ") · 应用 " + ver);
        call.resolve(ret);
    }

    /** 主题切换时同步 WebView 背景色（#RRGGBB）。 */
    @PluginMethod
    public void setBackground(PluginCall call) {
        final String hex = call.getString("hex", "#121317");
        getBridge().executeOnMainThread(
                new Runnable() {
                    @Override
                    public void run() {
                        try {
                            getBridge().getWebView().setBackgroundColor(Color.parseColor(hex));
                        } catch (Exception ignored) {
                            // 颜色不合法就保持原样
                        }
                        call.resolve();
                    }
                }
        );
    }

    /** 取走上次原生崩溃记录，取完即删。 */
    @PluginMethod
    public void takeCrash(final PluginCall call) {
        executor.execute(
                new Runnable() {
                    @Override
                    public void run() {
                        String crash = "";
                        try {
                            File f = new File(getContext().getFilesDir(), "last_crash.txt");
                            if (f.exists()) {
                                byte[] buf = new byte[(int) f.length()];
                                try (FileInputStream in = new FileInputStream(f)) {
                                    int n = in.read(buf);
                                    crash = new String(buf, 0, Math.max(n, 0), StandardCharsets.UTF_8);
                                }
                                //noinspection ResultOfMethodCallIgnored
                                f.delete();
                            }
                        } catch (Exception e) {
                            Log.w(TAG, "读取崩溃记录失败", e);
                        }
                        JSObject ret = new JSObject();
                        ret.put("crash", crash);
                        call.resolve(ret);
                    }
                }
        );
    }

    /**
     * 把文件存到公共「下载」目录（Android 10+ 用 MediaStore，不需要权限）；
     * 老系统退回应用外部文件目录，返回给人看的路径；失败返回空串。
     */
    @PluginMethod
    public void saveFile(final PluginCall call) {
        final Context ctx = getContext();
        final String name = call.getString("name", "chaincheck.log");
        final String text = call.getString("text", "");
        executor.execute(
                new Runnable() {
                    @Override
                    public void run() {
                        String path = writeDownload(ctx, name, text);
                        if (path.isEmpty()) {
                            path = writePrivate(ctx, name, text);
                        }
                        JSObject ret = new JSObject();
                        ret.put("path", path);
                        call.resolve(ret);
                    }
                }
        );
    }

    private static String writeDownload(Context ctx, String name, String text) {
        if (Build.VERSION.SDK_INT < 29) return "";
        try {
            byte[] bytes = text.getBytes(StandardCharsets.UTF_8);
            ContentValues cv = new ContentValues();
            cv.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
            cv.put(MediaStore.MediaColumns.MIME_TYPE, "text/plain");
            cv.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
            Uri uri = ctx.getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv);
            if (uri == null) return "";
            try (OutputStream os = ctx.getContentResolver().openOutputStream(uri)) {
                if (os == null) return "";
                os.write(bytes);
                os.flush();
            }
            return "下载/" + name;
        } catch (Exception e) {
            Log.e(TAG, "写下载目录失败，改存应用目录", e);
            return "";
        }
    }

    private static String writePrivate(Context ctx, String name, String text) {
        try {
            File dir = ctx.getExternalFilesDir("logs");
            if (dir == null) dir = ctx.getFilesDir();
            if (!dir.exists() && !dir.mkdirs()) return "";
            File f = new File(dir, name);
            try (FileWriter w = new FileWriter(f, false)) {
                w.write(text);
            }
            return f.getAbsolutePath();
        } catch (Exception e) {
            Log.e(TAG, "写日志文件失败", e);
            return "";
        }
    }

    /**
     * 1.0.6：日志留在应用私有目录（filesDir/logs/），按天分文件，自动清理 7 天前的旧日志。
     * 只有用户点「导出」时才复制到公共「下载」目录。
     */
    private static final int LOG_KEEP_DAYS = 7;

    private static File logDir(Context ctx) {
        File dir = new File(ctx.getFilesDir(), "logs");
        if (!dir.exists()) dir.mkdirs();
        return dir;
    }

    private static String logDate() {
        return new java.text.SimpleDateFormat("yyyyMMdd", java.util.Locale.US).format(new java.util.Date());
    }

    /** 删掉超过 7 天的日志文件。 */
    private static void pruneLogs(Context ctx) {
        try {
            File dir = logDir(ctx);
            File[] files = dir.listFiles();
            if (files == null) return;
            long cutoff = System.currentTimeMillis() - LOG_KEEP_DAYS * 24L * 60L * 60L * 1000L;
            for (File f : files) {
                if (f.isFile() && f.getName().endsWith(".log") && f.lastModified() < cutoff) {
                    //noinspection ResultOfMethodCallIgnored
                    f.delete();
                }
            }
        } catch (Exception e) {
            Log.w(TAG, "清理旧日志失败", e);
        }
    }

    @PluginMethod
    public void logAppend(final PluginCall call) {
        final String line = call.getString("line", "");
        if (line == null || line.isEmpty()) {
            call.resolve();
            return;
        }
        executor.execute(
                new Runnable() {
                    @Override
                    public void run() {
                        try {
                            Context ctx = getContext();
                            pruneLogs(ctx);
                            File f = new File(logDir(ctx), "chaincheck-" + logDate() + ".log");
                            try (FileWriter w = new FileWriter(f, true)) {
                                w.write(line);
                                if (!line.endsWith("\n")) w.write("\n");
                            }
                        } catch (Exception e) {
                            Log.w(TAG, "写日志失败", e);
                        }
                        call.resolve();
                    }
                }
        );
    }

    /** 列出私有目录里的日志文件（名字 + 大小），用于界面显示。 */
    @PluginMethod
    public void logList(PluginCall call) {
        try {
            Context ctx = getContext();
            pruneLogs(ctx);
            File[] files = logDir(ctx).listFiles();
            JSObject ret = new JSObject();
            JSONArray arr = new JSONArray();
            long total = 0;
            if (files != null) {
                java.util.Arrays.sort(files, new java.util.Comparator<File>() {
                    @Override
                    public int compare(File a, File b) { return a.getName().compareTo(b.getName()); }
                });
                for (File f : files) {
                    if (!f.isFile() || !f.getName().endsWith(".log")) continue;
                    JSObject o = new JSObject();
                    o.put("name", f.getName());
                    o.put("size", f.length());
                    o.put("modified", f.lastModified());
                    arr.put(o);
                    total += f.length();
                }
            }
            ret.put("files", arr);
            ret.put("total", total);
            call.resolve(ret);
        } catch (Exception e) {
            Log.w(TAG, "列日志失败", e);
            call.resolve(new JSObject());
        }
    }

    /** 读取全部日志文本（合并，按文件名顺序）。 */
    @PluginMethod
    public void logReadAll(final PluginCall call) {
        executor.execute(
                new Runnable() {
                    @Override
                    public void run() {
                        StringBuilder sb = new StringBuilder();
                        try {
                            Context ctx = getContext();
                            pruneLogs(ctx);
                            File[] files = logDir(ctx).listFiles();
                            if (files != null) {
                                java.util.Arrays.sort(files, new java.util.Comparator<File>() {
                                    @Override
                                    public int compare(File a, File b) { return a.getName().compareTo(b.getName()); }
                                });
                                for (File f : files) {
                                    if (!f.isFile() || !f.getName().endsWith(".log")) continue;
                                    try (FileInputStream in = new FileInputStream(f)) {
                                        byte[] buf = new byte[(int) Math.min(f.length(), 4 * 1024 * 1024)];
                                        int n = in.read(buf);
                                        if (n > 0) sb.append(new String(buf, 0, n, StandardCharsets.UTF_8));
                                    }
                                    sb.append("\n");
                                }
                            }
                        } catch (Exception e) {
                            Log.w(TAG, "读日志失败", e);
                        }
                        JSObject ret = new JSObject();
                        ret.put("text", sb.toString());
                        call.resolve(ret);
                    }
                }
        );
    }

    /** 导出：把全部保留的日志复制到公共「下载」目录（一个文件），返回路径。 */
    @PluginMethod
    public void logExport(final PluginCall call) {
        final String name = call.getString("name", "chaincheck-log.log");
        final String header = call.getString("header", "");
        executor.execute(
                new Runnable() {
                    @Override
                    public void run() {
                        String path = "";
                        try {
                            Context ctx = getContext();
                            pruneLogs(ctx);
                            StringBuilder sb = new StringBuilder();
                            sb.append(header);
                            File[] files = logDir(ctx).listFiles();
                            if (files != null) {
                                java.util.Arrays.sort(files, new java.util.Comparator<File>() {
                                    @Override
                                    public int compare(File a, File b) { return a.getName().compareTo(b.getName()); }
                                });
                                for (File f : files) {
                                    if (!f.isFile() || !f.getName().endsWith(".log")) continue;
                                    try (FileInputStream in = new FileInputStream(f)) {
                                        byte[] buf = new byte[(int) Math.min(f.length(), 8 * 1024 * 1024)];
                                        int n = in.read(buf);
                                        if (n > 0) sb.append(new String(buf, 0, n, StandardCharsets.UTF_8));
                                    }
                                    sb.append("\n");
                                }
                            }
                            path = writeDownload(ctx, name, sb.toString());
                            if (path.isEmpty()) path = writePrivate(ctx, name, sb.toString());
                        } catch (Exception e) {
                            Log.w(TAG, "导出日志失败", e);
                        }
                        JSObject ret = new JSObject();
                        ret.put("path", path);
                        call.resolve(ret);
                    }
                }
        );
    }

    /** 清空私有目录里的全部日志。 */
    @PluginMethod
    public void logClear(PluginCall call) {
        try {
            File[] files = logDir(getContext()).listFiles();
            if (files != null) {
                for (File f : files) {
                    if (f.isFile() && f.getName().endsWith(".log")) {
                        //noinspection ResultOfMethodCallIgnored
                        f.delete();
                    }
                }
            }
        } catch (Exception e) {
            Log.w(TAG, "清空日志失败", e);
        }
        call.resolve();
    }

    /**
     * 1.0.6：一次检查/复核期间唤起前台服务 + WakeLock，避免切到后台后 WebView 被冻结、结果不生成。
     * 调用方在请求开始前 start、结束时 stop（成功/失败/超时都调）。
     */
    @PluginMethod
    public void keepAliveStart(PluginCall call) {
        final String text = call.getString("text", "正在检查，完成后通知");
        getContext();
        try {
            Intent intent = new Intent(getContext(), CheckKeepAliveService.class);
            intent.putExtra(CheckKeepAliveService.EXTRA_TEXT, text);
            if (Build.VERSION.SDK_INT >= 26) {
                getContext().startForegroundService(intent);
            } else {
                getContext().startService(intent);
            }
            JSObject ret = new JSObject();
            ret.put("ok", true);
            call.resolve(ret);
        } catch (Exception e) {
            Log.w(TAG, "前台保活服务启动失败，页面仍会继续请求", e);
            JSObject ret = new JSObject();
            ret.put("ok", false);
            call.resolve(ret);
        }
    }

    @PluginMethod
    public void keepAliveStop(PluginCall call) {
        try {
            getContext().stopService(new Intent(getContext(), CheckKeepAliveService.class));
        } catch (Exception e) {
            Log.w(TAG, "停止前台保活服务失败", e);
        }
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    /**
     * 1.0.1 及以前页面是 file:///android_asset/app.html，localStorage 存在 file 源下；
     * 1.0.2 起换成 Capacitor 的本地 https 源，数据读不到。这里用一次隐藏 WebView
     * 加载同一个旧地址，读出旧 local 存储，供页面搬到新源。不是正常页面加载路径。
     */
    @PluginMethod
    public void migrateLegacyStorage(final PluginCall call) {
        final android.app.Activity activity = getActivity();
        getBridge().executeOnMainThread(
                new Runnable() {
                    @Override
                    public void run() {
                        final Handler handler = new Handler(Looper.getMainLooper());
                        final WebView[] holder = new WebView[1];
                        final boolean[] finished = { false };
                        final Runnable empty = new Runnable() {
                            @Override
                            public void run() {
                                if (finished[0]) return;
                                finished[0] = true;
                                handler.removeCallbacksAndMessages(null);
                                try {
                                    if (holder[0] != null) holder[0].destroy();
                                } catch (Exception ignored) {
                                    // 清理失败不影响结果
                                }
                                JSObject ret = new JSObject();
                                ret.put("data", "");
                                call.resolve(ret);
                            }
                        };
                        handler.postDelayed(empty, 4000);
                        try {
                            WebView w = new WebView(activity);
                            holder[0] = w;
                            WebSettings s = w.getSettings();
                            s.setJavaScriptEnabled(true);
                            s.setDomStorageEnabled(true);
                            s.setDatabaseEnabled(true);
                            s.setAllowFileAccess(true);
                            w.setWebViewClient(
                                    new WebViewClient() {
                                        @Override
                                        public void onPageFinished(WebView view, String url) {
                                            final String js =
                                                    "(function(){var o={};try{for(var i=0;i<localStorage.length;i++){" +
                                                    "var k=localStorage.key(i);" +
                                                    "if(k&&k.indexOf('chaincheck.')===0)o[k]=localStorage.getItem(k);" +
                                                    "}}catch(e){}return JSON.stringify(o);})()";
                                            view.evaluateJavascript(
                                                    js,
                                                    new ValueCallback<String>() {
                                                        @Override
                                                        public void onReceiveValue(String value) {
                                                            if (finished[0]) return;
                                                            finished[0] = true;
                                                            handler.removeCallbacksAndMessages(null);
                                                            String data = "";
                                                            try {
                                                                Object v = new JSONTokener(
                                                                                value == null ? "\"\"" : value
                                                                        )
                                                                        .nextValue();
                                                                data = v == null ? "" : v.toString();
                                                            } catch (Exception ignored) {
                                                                // 解析失败就当作没有旧数据
                                                            }
                                                            try {
                                                                if (holder[0] != null) holder[0].destroy();
                                                            } catch (Exception ignored) {
                                                                // 清理失败不影响结果
                                                            }
                                                            JSObject ret = new JSObject();
                                                            ret.put("data", data);
                                                            call.resolve(ret);
                                                        }
                                                    }
                                            );
                                        }
                                    }
                            );
                            w.loadUrl("file:///android_asset/app.html");
                        } catch (Exception e) {
                            Log.w(TAG, "读取旧版本地存储失败", e);
                            empty.run();
                        }
                    }
                }
        );
    }
}
