package org.constitutionlaw.app;

import android.app.Activity;
import android.graphics.Color;
import android.os.Build;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.WebView;

import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "AppSystemBars")
public class AppSystemBarsPlugin extends Plugin {

    private String lastStatusBarStyle = null;
    private String lastNavigationBarStyle = null;
    private String lastStatusBarColor = "transparent";
    private String lastNavigationBarColor = "transparent";
    private String lastBackgroundColor = null;
    private boolean lastEdgeToEdge = true;

    @Override
    protected void handleOnConfigurationChanged(android.content.res.Configuration newConfig) {
        super.handleOnConfigurationChanged(newConfig);
        if (lastStatusBarStyle != null && lastNavigationBarStyle != null) {
            final Activity activity = getActivity();
            if (activity != null) {
                activity.runOnUiThread(() -> applyStyleInternal(
                    activity,
                    lastStatusBarStyle,
                    lastNavigationBarStyle,
                    lastStatusBarColor,
                    lastNavigationBarColor,
                    lastBackgroundColor,
                    lastEdgeToEdge
                ));
            }
        }
    }

    @PluginMethod
    public void setStyle(PluginCall call) {
        final String statusBarStyle = call.getString("statusBarStyle", "light");
        final String navigationBarStyle = call.getString("navigationBarStyle", "light");
        final String statusBarColor = call.getString("statusBarColor", "transparent");
        final String navigationBarColor = call.getString("navigationBarColor", "transparent");
        final String backgroundColor = call.getString("backgroundColor", null);
        final boolean edgeToEdge = Boolean.TRUE.equals(call.getBoolean("edgeToEdge", true));

        lastStatusBarStyle = statusBarStyle;
        lastNavigationBarStyle = navigationBarStyle;
        lastStatusBarColor = statusBarColor;
        lastNavigationBarColor = navigationBarColor;
        lastBackgroundColor = backgroundColor;
        lastEdgeToEdge = edgeToEdge;

        final Activity activity = getActivity();
        if (activity == null) {
            call.reject("Activity unavailable");
            return;
        }

        activity.runOnUiThread(() -> {
            try {
                applyStyleInternal(
                    activity,
                    statusBarStyle,
                    navigationBarStyle,
                    statusBarColor,
                    navigationBarColor,
                    backgroundColor,
                    edgeToEdge
                );
                call.resolve();
            } catch (Exception ex) {
                call.reject("Failed to apply system bar style: " + ex.getMessage(), ex);
            }
        });
    }

    private void applyStyleInternal(
        Activity activity,
        String statusBarStyle,
        String navigationBarStyle,
        String statusBarColor,
        String navigationBarColor,
        String backgroundColor,
        boolean edgeToEdge
    ) {
        Window window = activity.getWindow();
        if (window == null) {
            return;
        }

                // Enable or disable Edge-to-Edge layout behind status & navigation bars
                WindowCompat.setDecorFitsSystemWindows(window, !edgeToEdge);

                // Ensure system bar background drawing is enabled and legacy translucent flags are cleared
                window.clearFlags(
                    WindowManager.LayoutParams.FLAG_TRANSLUCENT_STATUS
                        | WindowManager.LayoutParams.FLAG_TRANSLUCENT_NAVIGATION
                );
                window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);

                // Allow rendering into display cutouts (notches / punch-hole cameras)
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                    WindowManager.LayoutParams lp = window.getAttributes();
                    lp.layoutInDisplayCutoutMode =
                        WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
                    window.setAttributes(lp);
                }

                // Disable Android 10+ forced contrast scrim so light/gradient bars stay crisp and true
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    window.setStatusBarContrastEnforced(false);
                    window.setNavigationBarContrastEnforced(false);
                }

                final boolean lightStatusIcons = "light".equalsIgnoreCase(statusBarStyle);
                final boolean lightNavIcons = "light".equalsIgnoreCase(navigationBarStyle);

                int resolvedStatusColor = resolveBarColor(statusBarColor, edgeToEdge);
                int resolvedNavColor = resolveBarColor(navigationBarColor, edgeToEdge);

                // On Android 7.x (API 24-25), dark navigation bar icons are unsupported by the OS,
                // so apply a subtle dark translucent scrim if the app is showing a light background.
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O && lightNavIcons) {
                    resolvedNavColor = Color.parseColor("#66000000");
                }

                window.setStatusBarColor(resolvedStatusColor);
                window.setNavigationBarColor(resolvedNavColor);

                View decorView = window.getDecorView();
                WindowInsetsControllerCompat controller =
                    WindowCompat.getInsetsController(window, decorView);
                if (controller != null) {
                    // true = dark/black icons for light background; false = light/white icons for dark background
                    controller.setAppearanceLightStatusBars(lightStatusIcons);
                    controller.setAppearanceLightNavigationBars(lightNavIcons);
                }

                // Sync native root & WebView background so overscroll or transitions never flash black
                if (backgroundColor != null && !backgroundColor.isEmpty()) {
                    try {
                        int parsedBg = Color.parseColor(backgroundColor);
                        decorView.setBackgroundColor(parsedBg);
                        if (getBridge() != null) {
                            WebView webView = getBridge().getWebView();
                            if (webView != null) {
                                webView.setBackgroundColor(parsedBg);
                            }
                        }
                    } catch (IllegalArgumentException ignored) {
                        // Ignore malformed color values
                    }
                }

    }

    @PluginMethod
    public void getInsets(PluginCall call) {
        final Activity activity = getActivity();
        if (activity == null) {
            call.reject("Activity unavailable");
            return;
        }

        activity.runOnUiThread(() -> {
            JSObject result = new JSObject();
            if (activity instanceof MainActivity) {
                MainActivity main = (MainActivity) activity;
                result.put("top", main.getSafeTopDp());
                result.put("bottom", main.getSafeBottomDp());
                result.put("left", main.getSafeLeftDp());
                result.put("right", main.getSafeRightDp());
                call.resolve(result);
                return;
            }

            float density = activity.getResources().getDisplayMetrics().density;
            if (density <= 0f) density = 1f;

            WindowInsetsCompat rootInsets =
                ViewCompat.getRootWindowInsets(activity.getWindow().getDecorView());
            if (rootInsets != null) {
                Insets bars = rootInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
                );
                result.put("top", Math.round(bars.top / density));
                result.put("bottom", Math.round(bars.bottom / density));
                result.put("left", Math.round(bars.left / density));
                result.put("right", Math.round(bars.right / density));
            } else {
                result.put("top", 0);
                result.put("bottom", 0);
                result.put("left", 0);
                result.put("right", 0);
            }
            call.resolve(result);
        });
    }

    private int resolveBarColor(String colorValue, boolean edgeToEdge) {
        if (edgeToEdge || colorValue == null || colorValue.isEmpty() || "transparent".equalsIgnoreCase(colorValue)) {
            return Color.TRANSPARENT;
        }
        try {
            return Color.parseColor(colorValue);
        } catch (IllegalArgumentException ex) {
            return Color.TRANSPARENT;
        }
    }
}
