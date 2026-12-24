package kr.steamsale.app;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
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
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** 앱 안에 든 화면(assets)을 띄우고, 화면이 요청한 스팀 주소를 대신 읽어 줍니다. */
public class MainActivity extends Activity {
    private static final String STEAM = "https://store.steampowered.com/";
    private static final String STEAM_API = "https://api.steampowered.com/";
    /** 화면 파일을 보여줄 때 쓰는 가상 주소. 실제로 접속하지 않습니다. */
    private static final String HOME = "https://appassets.androidplatform.net/";
    /** 화면 파일의 새 버전을 찾는 곳. 아직 없으면 APK에 들어 있는 화면을 씁니다. */
    private static final String UPDATES = "https://raw.githubusercontent.com/dngkdngk2/steam-sale-app/main/www/";
    private final ExecutorService network = Executors.newFixedThreadPool(2);
    private WebView web;
    private Updater updater;
    private File folder;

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
        web.loadUrl(HOME + "index.html?top=" + top);
        network.execute(new Runnable() {
            @Override
            public void run() {
                try {
                    updater.update(new Updater.Source() {
                        @Override
                        public byte[] read(String name) throws IOException {
                            HttpURLConnection connection = connect(UPDATES + name);
                            try {
                                if (connection.getResponseCode() != 200) throw new IOException("새 버전 없음");
                                return Updater.readAll(connection.getInputStream());
                            } finally {
                                connection.disconnect();
                            }
                        }
                    });
                } catch (Exception e) {
                    Log.i("SteamSale", "업데이트를 받지 않았습니다: " + e.getMessage());
                }
            }
        });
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
            return new WebResourceResponse(type, "UTF-8", in);
        } catch (IOException e) {
            return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", null, new ByteArrayInputStream(new byte[0]));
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
