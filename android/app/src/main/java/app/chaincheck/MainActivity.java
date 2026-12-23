package app.chaincheck;

import android.os.Bundle;
import android.util.Log;
import com.getcapacitor.BridgeActivity;
import androidx.activity.OnBackPressedCallback;
import android.webkit.WebView;
import java.io.File;
import java.io.FileWriter;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

public class MainActivity extends BridgeActivity {

    private static final String TAG = "ChainCheck";

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(ChainNativePlugin.class);
        super.onCreate(savedInstanceState);
        installCrashHandler();
        installBackHandler();
    }

    /*
     * 1.0.7：系统返回手势 / 返回键统一交给页面自己的返回栈（App.vue 的 window.__chainBack）：
     * 关弹层 → 退二级页 → 检查「结果」回「原文」→ 最外层再结束应用。
     * 不再依赖 WebView 的网页历史（canGoBack/goBack），行为像原生 App。
     * 使用 OnBackPressedCallback 以覆盖 Android 13+ 的返回手势。
     */
    private void installBackHandler() {
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                final WebView w;
                try {
                    w = (bridge != null) ? bridge.getWebView() : null;
                } catch (Exception e) {
                    finish();
                    return;
                }
                if (w == null) { finish(); return; }
                /* 1.0.7：返回全部交给页面自己的返回栈（App.vue 的 window.__chainBack）。
                 * 返回 1 = 已处理（关弹层或退一级页面）；0 = 已经在最外层，直接退出应用。
                 * 不再走 WebView 的 canGoBack/goBack —— 那是浏览器网页的返回方式。 */
                w.evaluateJavascript(
                        "(function(){try{return (window.__chainBack&&window.__chainBack())?1:0}catch(e){return 0}})()",
                        new android.webkit.ValueCallback<String>() {
                            @Override
                            public void onReceiveValue(String value) {
                                final boolean consumed = "1".equals(value) || "\"1\"".equals(value);
                                if (consumed) return;
                                finish();
                            }
                        });
            }
        });
    }

    /* 原生层崩溃：写进私有目录，下次启动由界面取走并显示。 */
    private void installCrashHandler() {
        final Thread.UncaughtExceptionHandler def = Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler(new Thread.UncaughtExceptionHandler() {
            @Override
            public void uncaughtException(Thread t, Throwable e) {
                try {
                    File f = new File(getFilesDir(), "last_crash.txt");
                    try (FileWriter w = new FileWriter(f, false)) {
                        w.write(new SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.US).format(new Date()) + "\n");
                        w.write(Log.getStackTraceString(e));
                    }
                } catch (Throwable ignored) {
                    // 崩溃处理里再出错就交给系统
                }
                if (def != null) {
                    def.uncaughtException(t, e);
                }
            }
        });
    }
}
