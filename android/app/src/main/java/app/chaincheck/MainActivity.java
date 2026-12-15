package app.chaincheck;

import android.os.Bundle;
import android.util.Log;
import com.getcapacitor.BridgeActivity;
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
