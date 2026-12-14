package app.chaincheck;

import android.app.Activity;
import android.content.ContentValues;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Log;
import android.view.KeyEvent;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.File;
import java.io.FileWriter;
import java.io.OutputStream;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/**
 * 链检 alpha 的 Android 外壳。
 *
 * 职责只有五件：
 * 1. 加载打包在 assets 里的单文件界面；
 * 2. 允许 file:// 页面跨域请求 API（浏览器里会被 CORS 挡住，WebView 里可以放开）；
 * 3. 接管 <input type="file">，让"选择文件"能打开系统文件选择器；
 * 4. 把日志送出去：系统分享面板 / 应用私有目录；
 * 5. 把原生崩溃写下来，下次启动时交给界面显示。
 *
 * 业务逻辑全在 assets/app.html，改界面不需要重新编译 Java。
 */
public class MainActivity extends Activity {

    private static final String TAG = "ChainCheck";
    private static final int REQ_FILE = 1001;

    private WebView web;
    private ValueCallback<Uri[]> pending;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        installCrashHandler();

        web = new WebView(this);
        web.setBackgroundColor(Color.rgb(0x12, 0x13, 0x17));

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(true);
        s.setAllowContentAccess(true);
        s.setAllowFileAccessFromFileURLs(true);
        s.setAllowUniversalAccessFromFileURLs(true);
        /* 手机上这页是单列布局，缩放没意义，关掉能省一圈手势计算 */
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setMediaPlaybackRequiresUserGesture(true);
        s.setDefaultTextEncodingName("utf-8");

        web.addJavascriptInterface(new Bridge(), "ChainBridge");

        web.setWebViewClient(new WebViewClient());
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> cb,
                                             FileChooserParams params) {
                if (pending != null) {
                    pending.onReceiveValue(null);
                }
                pending = cb;
                try {
                    startActivityForResult(params.createIntent(), REQ_FILE);
                    return true;
                } catch (Exception e) {
                    Log.e(TAG, "打不开文件选择器", e);
                    pending = null;
                    return false;
                }
            }

            @Override
            public boolean onConsoleMessage(android.webkit.ConsoleMessage msg) {
                Log.d(TAG, msg.message() + " @" + msg.sourceId() + ":" + msg.lineNumber());
                return true;
            }
        });

        setContentView(web);
        web.loadUrl("file:///android_asset/app.html");
    }

    /* 原生层崩溃：写进私有目录，下次启动由界面取走并显示。 */
    private void installCrashHandler() {
        final Thread.UncaughtExceptionHandler def = Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler(new Thread.UncaughtExceptionHandler() {
            @Override
            public void uncaughtException(Thread t, Throwable e) {
                try {
                    File f = new File(getFilesDir(), "last_crash.txt");
                    FileWriter w = new FileWriter(f, false);
                    w.write(new SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.US).format(new Date()) + "\n");
                    w.write(Log.getStackTraceString(e));
                    w.close();
                } catch (Throwable ignored) {
                    // 崩溃处理里再出错就交给系统
                }
                if (def != null) {
                    def.uncaughtException(t, e);
                }
            }
        });
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        if (req == REQ_FILE) {
            Uri[] result = null;
            if (res == RESULT_OK && data != null && data.getData() != null) {
                result = new Uri[] { data.getData() };
            }
            if (pending != null) {
                pending.onReceiveValue(result);
                pending = null;
            }
            return;
        }
        super.onActivityResult(req, res, data);
    }

    @Override
    public boolean onKeyDown(int code, KeyEvent event) {
        if (code == KeyEvent.KEYCODE_BACK && web != null && web.canGoBack()) {
            web.goBack();
            return true;
        }
        return super.onKeyDown(code, event);
    }

    /** 暴露给页面的原生能力。方法名与 assets/app.html 里的调用一一对应。 */
    private class Bridge {

        @JavascriptInterface
        public String info() {
            String ver = "?";
            try {
                ver = getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
            } catch (Exception ignored) {
            }
            return "Android " + Build.VERSION.RELEASE + " (API " + Build.VERSION.SDK_INT + ") · 应用 " + ver;
        }

        /** 主题切换时同步 WebView 背景色（#RRGGBB）。 */
        @JavascriptInterface
        public void setBackground(final String hex) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        web.setBackgroundColor(Color.parseColor(hex));
                    } catch (Exception ignored) {
                    }
                }
            });
        }

        /** 用系统浏览器打开链接（更新检测的「去下载」）。只接受 http/https。 */
        @JavascriptInterface
        public void open(final String url) {
            final String u = url == null ? "" : url.trim();
            if (!(u.startsWith("https://") || u.startsWith("http://"))) return;
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(u)));
                    } catch (Exception e) {
                        Log.w(TAG, "无法打开链接", e);
                    }
                }
            });
        }

        /** 当前安装包的 versionCode，更新检测用它比较版本。 */
        @JavascriptInterface
        public int versionCode() {
            try {
                if (Build.VERSION.SDK_INT >= 28) {
                    return (int) getPackageManager().getPackageInfo(getPackageName(), 0).getLongVersionCode();
                }
                return getPackageManager().getPackageInfo(getPackageName(), 0).versionCode;
            } catch (Exception e) {
                return 0;
            }
        }

        @JavascriptInterface
        public void share(final String text) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    Intent i = new Intent(Intent.ACTION_SEND);
                    i.setType("text/plain");
                    i.putExtra(Intent.EXTRA_SUBJECT, "链检运行日志");
                    i.putExtra(Intent.EXTRA_TEXT, text);
                    startActivity(Intent.createChooser(i, "分享日志"));
                }
            });
        }

        /** 写到应用私有目录，返回路径；失败返回空串。 */
        @JavascriptInterface
        public String save(String text) {
            try {
                File dir = getExternalFilesDir("logs");
                if (dir == null) dir = getFilesDir();
                if (!dir.exists() && !dir.mkdirs()) return "";
                File f = new File(dir, "chaincheck-" +
                        new SimpleDateFormat("yyyyMMdd-HHmmss", Locale.US).format(new Date()) + ".log");
                FileWriter w = new FileWriter(f, false);
                w.write(text);
                w.close();
                return f.getAbsolutePath();
            } catch (Exception e) {
                Log.e(TAG, "写日志失败", e);
                return "";
            }
        }

        /**
         * 把日志存成文件交给用户：优先落到公共「下载」目录（Android 10+ 用 MediaStore，
         * 不需要任何权限，文件管理器里能直接看到并分享），老系统退回应用外部目录。
         * 返回给人看的路径；失败返回空串。
         */
        @JavascriptInterface
        public String saveFile(String name, String text) {
            byte[] bytes;
            try {
                bytes = text.getBytes("UTF-8");
            } catch (Exception e) {
                bytes = new byte[0];
            }
            if (Build.VERSION.SDK_INT >= 29) {
                try {
                    ContentValues cv = new ContentValues();
                    cv.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
                    cv.put(MediaStore.MediaColumns.MIME_TYPE, "text/plain");
                    cv.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                    Uri uri = getContentResolver()
                            .insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv);
                    if (uri != null) {
                        OutputStream os = getContentResolver().openOutputStream(uri);
                        if (os != null) {
                            os.write(bytes);
                            os.flush();
                            os.close();
                            return "下载/" + name;
                        }
                    }
                } catch (Exception e) {
                    Log.e(TAG, "写下载目录失败，改存应用目录", e);
                }
            }
            try {
                File dir = getExternalFilesDir("logs");
                if (dir == null) dir = getFilesDir();
                if (!dir.exists() && !dir.mkdirs()) return "";
                File f = new File(dir, name);
                FileWriter w = new FileWriter(f, false);
                w.write(text);
                w.close();
                return f.getAbsolutePath();
            } catch (Exception e) {
                Log.e(TAG, "写日志文件失败", e);
                return "";
            }
        }

        /** 取走上次原生崩溃记录，取完即删。 */
        @JavascriptInterface
        public String takeCrash() {
            try {
                File f = new File(getFilesDir(), "last_crash.txt");
                if (!f.exists()) return "";
                byte[] buf = new byte[(int) f.length()];
                java.io.FileInputStream in = new java.io.FileInputStream(f);
                int n = in.read(buf);
                in.close();
                f.delete();
                return new String(buf, 0, Math.max(n, 0), "UTF-8");
            } catch (Exception e) {
                return "";
            }
        }
    }
}
