package org.constitutionlaw.app;

import android.content.res.Configuration;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.WebView;

import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;

public class MainActivity extends BridgeActivity {

    private int safeTopDp = 0;
    private int safeBottomDp = 0;
    private int safeLeftDp = 0;
    private int safeRightDp = 0;
    private WebViewListener safeAreaWebViewListener;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(AppSystemBarsPlugin.class);
        registerPlugin(AppUpdaterPlugin.class);
        super.onCreate(savedInstanceState);
        configureInitialEdgeToEdge();
        attachSafeAreaInsetListener();
        attachPageVisibleInsetSync();
    }

    @Override
    public void onResume() {
        super.onResume();
        if (getWindow() != null) {
            ViewCompat.requestApplyInsets(getWindow().getDecorView());
        }
        pushInsetsToWebView();
    }

    public int getSafeTopDp() {
        return safeTopDp;
    }

    public int getSafeBottomDp() {
        return safeBottomDp;
    }

    public int getSafeLeftDp() {
        return safeLeftDp;
    }

    public int getSafeRightDp() {
        return safeRightDp;
    }

    private void configureInitialEdgeToEdge() {
        Window window = getWindow();
        if (window == null) return;

        WindowCompat.setDecorFitsSystemWindows(window, false);
        window.clearFlags(
            WindowManager.LayoutParams.FLAG_TRANSLUCENT_STATUS
                | WindowManager.LayoutParams.FLAG_TRANSLUCENT_NAVIGATION
        );
        window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            WindowManager.LayoutParams lp = window.getAttributes();
            lp.layoutInDisplayCutoutMode =
                WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            window.setAttributes(lp);
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            window.setStatusBarContrastEnforced(false);
            window.setNavigationBarContrastEnforced(false);
        }

        boolean isNightMode =
            (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK)
                == Configuration.UI_MODE_NIGHT_YES;

        int initialBg = Color.parseColor(isNightMode ? "#090B10" : "#F4F6FA");
        window.setStatusBarColor(Color.TRANSPARENT);
        window.setNavigationBarColor(
            Build.VERSION.SDK_INT < Build.VERSION_CODES.O && !isNightMode
                ? Color.parseColor("#66000000")
                : Color.TRANSPARENT
        );

        View decorView = window.getDecorView();
        decorView.setPadding(0, 0, 0, 0);
        decorView.setBackgroundColor(initialBg);
        if (getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().setBackgroundColor(initialBg);
        }

        WindowInsetsControllerCompat controller =
            WindowCompat.getInsetsController(window, decorView);
        if (controller != null) {
            controller.setAppearanceLightStatusBars(!isNightMode);
            controller.setAppearanceLightNavigationBars(!isNightMode);
        }
    }

    private void attachSafeAreaInsetListener() {
        Window window = getWindow();
        if (window == null) return;

        final View decorView = window.getDecorView();
        ViewCompat.setOnApplyWindowInsetsListener(decorView, (view, windowInsets) -> {
            Insets bars = windowInsets.getInsets(
                WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
            );
            Insets ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime());
            boolean keyboardVisible = windowInsets.isVisible(WindowInsetsCompat.Type.ime());

            // Keep true Edge-to-Edge (zero system-bar padding on decorView) while lifting content for the IME keyboard
            view.setPadding(0, 0, 0, keyboardVisible ? ime.bottom : 0);

            float density = getResources().getDisplayMetrics().density;
            if (density <= 0f) density = 1f;

            safeTopDp = Math.max(0, Math.round(bars.top / density));
            safeBottomDp = keyboardVisible ? 0 : Math.max(0, Math.round(bars.bottom / density));
            safeLeftDp = Math.max(0, Math.round(bars.left / density));
            safeRightDp = Math.max(0, Math.round(bars.right / density));

            pushInsetsToWebView();
            return windowInsets;
        });

        ViewCompat.requestApplyInsets(decorView);
    }

    private void attachPageVisibleInsetSync() {
        if (getBridge() == null || safeAreaWebViewListener != null) return;
        safeAreaWebViewListener = new WebViewListener() {
            @Override
            public void onPageCommitVisible(WebView view, String url) {
                super.onPageCommitVisible(view, url);
                pushInsetsToWebView();
                if (getWindow() != null) {
                    ViewCompat.requestApplyInsets(getWindow().getDecorView());
                }
            }
        };
        getBridge().addWebViewListener(safeAreaWebViewListener);
    }

    private void pushInsetsToWebView() {
        if (getBridge() == null) return;
        final WebView webView = getBridge().getWebView();
        if (webView == null) return;

        final String js =
            "(function(){var r=document.documentElement;if(!r)return;"
                + "r.style.setProperty('--app-safe-top','" + safeTopDp + "px');"
                + "r.style.setProperty('--app-safe-bottom','" + safeBottomDp + "px');"
                + "r.style.setProperty('--app-safe-left','" + safeLeftDp + "px');"
                + "r.style.setProperty('--app-safe-right','" + safeRightDp + "px');"
                + "})();";

        webView.post(() -> webView.evaluateJavascript(js, null));
    }
}
