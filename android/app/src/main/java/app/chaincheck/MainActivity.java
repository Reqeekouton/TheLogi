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
     * 1.0.6：系统返回手势 / 返回键先交给页面里自己的历史（App.vue 的 popstate 会回上一页）。
     * 页面历史已经到顶（canGoBack=false）时再交给系统默认（退出）。
     * 这也覆盖 Android 13+ 的预测返回手势（OnBackPressedCallback 是官方推荐入口）。
     */
    private void installBackHandler() {
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView w = null;
                try {
                    if (bridge != null) w = bridge.getWebView();
                } catch (Exception ignored) {
                    // 拿不到 WebView 就走默认
                }
                if (w != null && w.canGoBack()) {
                    w.goBack();
                    return;
                }
                /* 页面没有历史可退：退出 App（等同系统默认返回）。 */
                finish();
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
