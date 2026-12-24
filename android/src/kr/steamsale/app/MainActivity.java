package kr.steamsale.app;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.SystemClock;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.util.Log;
import android.view.View;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Collections;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** 앱 안에 든 화면(assets)을 띄우고, 화면이 요청한 스팀 주소를 대신 읽어 줍니다. */
public class MainActivity extends Activity {
    private static final String STEAM = "https://store.steampowered.com/";
    private static final String STEAM_API = "https://api.steampowered.com/";
    /** 화면 파일을 보여줄 때 쓰는 가상 주소. 실제로 접속하지 않습니다. */
    private static final String HOME = "https://appassets.androidplatform.net/";
    /** 화면 파일의 새 버전을 찾는 곳. 아직 없으면 APK에 들어 있는 화면을 씁니다. */
    private static final String UPDATES = "https://raw.githubusercontent.com/dngkdngk2/steam-sale-app/";
    private static final String NEWEST = "https://api.github.com/repos/dngkdngk2/steam-sale-app/commits/main";
    private static final long CHECK_EVERY_MS = 60 * 1000;
    private final ExecutorService network = Executors.newFixedThreadPool(2);
    private WebView web;
    private Updater updater;
    private volatile File folder;
    private String page;
    private long checked;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        updater = new Updater(new File(getFilesDir(), "www"), builtInVersion());
        folder = updater.open();
        web = new WebView(this);
        web.setBackgroundColor(getColor(R.color.bg));
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.addJavascriptInterface(new Bridge(), "Native");
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return request.getUrl().toString().startsWith(HOME) ? local(request.getUrl().getLastPathSegment()) : null;
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                open(request.getUrl());
                return true;
            }
        });
        setContentView(web);
        // 맨 위 그림이 상태 표시줄 뒤까지 이어지게 하고, 그 높이를 화면에 알려 줍니다.
        web.setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN);
        int id = getResources().getIdentifier("status_bar_height", "dimen", "android");
        int top = id == 0 ? 24 : Math.round(getResources().getDimensionPixelSize(id) / getResources().getDisplayMetrics().density);
        page = HOME + "index.html?top=" + top;
        web.loadUrl(page);
    }

    /** 앱을 열거나 다른 앱에서 돌아올 때마다 새 버전이 있는지 봅니다. */
    @Override
    protected void onStart() {
        super.onStart();
        long now = SystemClock.elapsedRealtime();
        if (checked != 0 && now - checked < CHECK_EVERY_MS) return;
        checked = now;
        network.execute(new Runnable() {
            @Override
            public void run() {
                try {
                    final String from = UPDATES + newestCommit() + "/www/";
                    boolean updated = updater.update(new Updater.Source() {
                        @Override
                        public byte[] read(String name) throws IOException { return download(from + name); }

                        @Override
                        public byte[] builtIn(String name) {
                            try {
                                return Updater.readAll(getAssets().open(name));
                            } catch (IOException e) {
                                return null;
                            }
                        }
                    });
                    if (updated) offerUpdate();
                } catch (Exception e) {
                    Log.i("SteamSale", "업데이트를 받지 않았습니다: " + e.getMessage());
                }
            }
        });
    }

    /** 브랜치 이름으로 받으면 몇 분 전 파일이 섞여 올 수 있어, 가장 새로운 커밋을 찾아 그 파일을 받습니다. */
    private static String newestCommit() {
        try {
            String commit = new String(download(NEWEST), "UTF-8").trim();
            if (commit.matches("[0-9a-f]{40}")) return commit;
        } catch (IOException e) {
            // 못 찾으면 브랜치 이름을 씁니다.
        }
        return "main";
    }

    /** 아직 아무것도 누르지 않았으면 바로 새 버전으로 바꾸고, 쓰는 중이면 화면에서 물어봅니다. */
    private void offerUpdate() {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (isDestroyed()) return;
                web.evaluateJavascript("window.offerUpdate ? offerUpdate() : false", new ValueCallback<String>() {
                    @Override
                    public void onReceiveValue(String asked) {
                        if (!"true".equals(asked)) applyUpdate();
                    }
                });
            }
        });
    }

    private void applyUpdate() {
        if (isDestroyed()) return;
        folder = updater.open();
        web.loadUrl(page);
    }

    private int builtInVersion() {
        try {
            return Integer.parseInt(new String(Updater.readAll(getAssets().open("version.txt")), "UTF-8").trim());
        } catch (IOException e) {
            return 0;
        }
    }

    private WebResourceResponse local(String name) {
        String type = name.endsWith(".html") ? "text/html" : name.endsWith(".js") ? "text/javascript"
                : name.endsWith(".css") ? "text/css" : "font/woff2";
        try {
            InputStream in = folder == null ? getAssets().open(name) : new FileInputStream(new File(folder, name));
            // 새 버전으로 바꿀 때 이전 파일이 남아 있지 않게 합니다.
            return new WebResourceResponse(type, "UTF-8", 200, "OK", Collections.singletonMap("Cache-Control", "no-store"), in);
        } catch (IOException e) {
            return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", null, new ByteArrayInputStream(new byte[0]));
        }
    }

    private static byte[] download(String url) throws IOException {
        HttpURLConnection connection = connect(url);
        try {
            if (url.equals(NEWEST)) connection.setRequestProperty("Accept", "application/vnd.github.sha");
            if (connection.getResponseCode() != 200) throw new IOException("응답 " + connection.getResponseCode());
            return Updater.readAll(connection.getInputStream());
        } finally {
            connection.disconnect();
        }
    }

    private static HttpURLConnection connect(String url) throws IOException {
        HttpURLConnection connection = (HttpURLConnection) new URL(url).openConnection();
        connection.setConnectTimeout(15000);
        connection.setReadTimeout(20000);
        connection.setRequestProperty("Accept-Language", "ko-KR,ko;q=0.9");
        return connection;
    }

    /** 상점 페이지를 상점 앱이나 브라우저에서 엽니다. */
    private void open(Uri uri) {
        if (!"https".equals(uri.getScheme())) return;
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri));
        } catch (ActivityNotFoundException e) {
            Toast.makeText(this, "페이지를 열 수 있는 앱이 없습니다.", Toast.LENGTH_SHORT).show();
        }
    }

    @Override
    public void onBackPressed() {
        web.evaluateJavascript("window.goBack ? goBack() : false", new ValueCallback<String>() {
            @Override
            public void onReceiveValue(String handled) {
                if (!"true".equals(handled)) finish();
            }
        });
    }

    @Override
    protected void onDestroy() {
        network.shutdownNow();
        web.destroy();
        super.onDestroy();
    }

    private class Bridge {
        @JavascriptInterface
        public void ready() { updater.ready(); }

        /** 화면에서 "바꾸기"를 눌렀을 때 받아 둔 새 버전으로 바꿉니다. */
        @JavascriptInterface
        public void applyUpdate() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() { MainActivity.this.applyUpdate(); }
            });
        }

        /** 스팀 말고 다른 상점의 주소도 열 수 있는지. 이 함수가 없는 예전 앱은 스팀만 엽니다. */
        @JavascriptInterface
        public boolean opensAnyStore() { return true; }

        @JavascriptInterface
        public void get(final String url, final int id) {
            network.execute(new Runnable() {
                @Override
                public void run() {
                    int status = 0;
                    String body = "";
                    try {
                        if (!url.startsWith(STEAM) && !url.startsWith(STEAM_API)) throw new IOException("허용하지 않는 주소");
                        HttpURLConnection connection = connect(url);
                        try {
                            int code = connection.getResponseCode();
                            if (code == 200) body = new String(Updater.readAll(connection.getInputStream()), "UTF-8");
                            status = code;
                        } finally {
                            connection.disconnect();
                        }
                    } catch (IOException e) {
                        status = 0;
                    }
                    reply("onNative(" + id + "," + status + "," + JSONObject.quote(body) + ")");
                }
            });
        }
    }

    private void reply(final String script) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (!isDestroyed()) web.evaluateJavascript(script, null);
            }
        });
    }
}
