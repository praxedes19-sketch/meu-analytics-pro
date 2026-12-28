package com.praxedes.meuanalyticspro;

import android.Manifest;
import android.annotation.SuppressLint;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import androidx.appcompat.app.AlertDialog;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout;
import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import com.google.firebase.messaging.FirebaseMessaging;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.TimeUnit;

public class MainActivity extends AppCompatActivity {

    private static final String APP_URL = "https://meu-analytics-pro.praxedes19.workers.dev";
    private WebView webView;
    private SwipeRefreshLayout swipeRefresh;

    private class AndroidBridge {
        @JavascriptInterface
        public void showNotification(String title, String body, int id) {
            NotificationHelper.show(getApplicationContext(), title, body, id);
        }

        @JavascriptInterface
        public void syncLastNotificationId(int id) {
            NotificationHelper.setLastNotificationId(getApplicationContext(), id);
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        NotificationHelper.ensureChannel(this);
        requestNotificationPermissionIfNeeded();
        scheduleBackgroundNotifications();
        registerFcmDeviceToken();
        checkForAppUpdate();

        ViewGroup.LayoutParams matchParent = new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        );

        swipeRefresh = new SwipeRefreshLayout(this);
        swipeRefresh.setLayoutParams(matchParent);
        swipeRefresh.setBackgroundColor(Color.parseColor("#070b14"));
        swipeRefresh.setColorSchemeColors(
                Color.parseColor("#6366f1"),
                Color.parseColor("#06b6d4"),
                Color.parseColor("#10b981")
        );
        swipeRefresh.setProgressBackgroundColorSchemeColor(Color.parseColor("#0f172a"));

        webView = new WebView(this);
        webView.setLayoutParams(new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        ));
        webView.setBackgroundColor(Color.parseColor("#070b14"));

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(webView, true);

        webView.addJavascriptInterface(new AndroidBridge(), "AndroidBridge");
        webView.setWebChromeClient(new WebChromeClient());
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (uri != null && uri.getHost() != null && uri.getHost().endsWith("workers.dev")) {
                    return false;
                }
                if (uri != null) {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri));
                    return true;
                }
                return false;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                swipeRefresh.setRefreshing(false);
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) {
                    swipeRefresh.setRefreshing(false);
                    String offlineHtml =
                            "<html><body style='background:#070b14;color:#f1f5f9;font-family:sans-serif;" +
                            "display:flex;flex-direction:column;align-items:center;justify-content:center;height:100vh;text-align:center;padding:24px;'>" +
                            "<h2 style='margin-bottom:10px;'>Sem conexão no momento</h2>" +
                            "<p style='color:#94a3b8;margin-bottom:22px;'>Verifique sua internet e toque abaixo para tentar novamente.</p>" +
                            "<button onclick='window.location.href=\"" + APP_URL + "\"' " +
                            "style='background:#6366f1;color:#fff;border:none;padding:12px 22px;border-radius:10px;font-size:15px;font-weight:bold;'>Tentar Novamente</button>" +
                            "</body></html>";
                    view.loadDataWithBaseURL(null, offlineHtml, "text/html", "UTF-8", null);
                }
            }
        });

        swipeRefresh.setOnRefreshListener(() -> webView.reload());
        swipeRefresh.setOnChildScrollUpCallback((parent, child) -> webView.getScrollY() > 0);
        swipeRefresh.addView(webView);
        setContentView(swipeRefresh, matchParent);

        if (savedInstanceState == null) {
            swipeRefresh.setRefreshing(true);
            webView.loadUrl(APP_URL);
        }
    }

    private void requestNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                    != PackageManager.PERMISSION_GRANTED) {
                ActivityCompat.requestPermissions(
                        this,
                        new String[]{Manifest.permission.POST_NOTIFICATIONS},
                        1001
                );
            }
        }
    }

    private void scheduleBackgroundNotifications() {
        Constraints constraints = new Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build();
        PeriodicWorkRequest workRequest = new PeriodicWorkRequest.Builder(
                NotificationWorker.class,
                15,
                TimeUnit.MINUTES
        )
                .setConstraints(constraints)
                .build();
        WorkManager.getInstance(this).enqueueUniquePeriodicWork(
                "meu_analytics_notif_sync",
                ExistingPeriodicWorkPolicy.KEEP,
                workRequest
        );
    }

    private void registerFcmDeviceToken() {
        try {
            FirebaseMessaging.getInstance().getToken().addOnCompleteListener(task -> {
                if (task.isSuccessful() && task.getResult() != null) {
                    MyFirebaseMessagingService.registerTokenInCloud(task.getResult());
                }
            });
        } catch (Exception ignored) {}
    }

    private void checkForAppUpdate() {
        new Thread(() -> {
            HttpURLConnection conn = null;
            try {
                String currentVersion = getPackageManager()
                        .getPackageInfo(getPackageName(), 0).versionName;
                URL url = new URL("https://api.github.com/repos/praxedes19-sketch/meu-analytics-pro/releases/latest");
                conn = (HttpURLConnection) url.openConnection();
                conn.setRequestMethod("GET");
                conn.setRequestProperty("Accept", "application/vnd.github+json");
                conn.setConnectTimeout(6000);
                conn.setReadTimeout(6000);

                if (conn.getResponseCode() != 200) return;

                BufferedReader reader = new BufferedReader(new InputStreamReader(conn.getInputStream()));
                StringBuilder sb = new StringBuilder();
                String line;
                while ((line = reader.readLine()) != null) sb.append(line);
                reader.close();

                JSONObject json = new JSONObject(sb.toString());
                String latestTag = json.optString("tag_name", "").trim();
                String latestClean = latestTag.startsWith("v") ? latestTag.substring(1) : latestTag;
                String currentClean = currentVersion != null && currentVersion.startsWith("v")
                        ? currentVersion.substring(1) : (currentVersion != null ? currentVersion : "0.0.0");

                if (latestClean.isEmpty() || !isNewerVersion(latestClean, currentClean)) {
                    return;
                }

                String downloadUrl = json.optString("html_url", "");
                JSONArray assets = json.optJSONArray("assets");
                if (assets != null) {
                    for (int i = 0; i < assets.length(); i++) {
                        JSONObject asset = assets.getJSONObject(i);
                        if (asset.optString("name", "").endsWith(".apk")) {
                            downloadUrl = asset.optString("browser_download_url", downloadUrl);
                            break;
                        }
                    }
                }

                final String finalUrl = downloadUrl;
                final String finalTag = latestTag;
                runOnUiThread(() -> {
                    if (isFinishing() || isDestroyed()) return;
                    new AlertDialog.Builder(MainActivity.this)
                            .setTitle("🚀 Nova versão disponível (" + finalTag + ")")
                            .setMessage("Há uma atualização do aplicativo Meu Analytics Pro pronta para baixar. Deseja atualizar agora?")
                            .setPositiveButton("Atualizar Agora", (dialog, which) -> {
                                if (!finalUrl.isEmpty()) {
                                    startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(finalUrl)));
                                }
                            })
                            .setNegativeButton("Depois", null)
                            .show();
                });
            } catch (Exception ignored) {
            } finally {
                if (conn != null) conn.disconnect();
            }
        }).start();
    }

    private boolean isNewerVersion(String latest, String current) {
        try {
            String[] lParts = latest.split("\\.");
            String[] cParts = current.split("\\.");
            int max = Math.max(lParts.length, cParts.length);
            for (int i = 0; i < max; i++) {
                int lv = i < lParts.length ? Integer.parseInt(lParts[i].replaceAll("[^0-9]", "")) : 0;
                int cv = i < cParts.length ? Integer.parseInt(cParts[i].replaceAll("[^0-9]", "")) : 0;
                if (lv > cv) return true;
                if (lv < cv) return false;
            }
        } catch (Exception ignored) {}
        return false;
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }
}
