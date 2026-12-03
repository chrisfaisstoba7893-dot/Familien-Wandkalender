package de.familien.wandkalender;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.net.ConnectivityManager;
import android.net.NetworkInfo;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.tts.TextToSpeech;
import android.text.InputType;
import android.view.KeyEvent;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import java.net.URLEncoder;
import java.util.Locale;

/**
 * Familien-Wandkalender als App.
 * Zeigt die Board-Seite (GitHub Pages, web/index.html) im Vollbild und holt die Daten über den
 * eigenen Board-Link (Google Apps Script). Der Link wird beim ersten Start eingegeben und nur
 * auf dem Gerät gespeichert.
 *
 * Extras gegenüber dem Browser: Ton ohne Antippen, Vorlesen über die Android-Sprachausgabe,
 * Display bleibt an, beim Abdunkeln wird die echte Helligkeit heruntergeregelt.
 * Menü: Zurück-Taste drücken (Board-Link ändern, neu laden, beenden).
 */
public class MainActivity extends Activity {

    static final String PAGE = "https://chrisfaisstoba7893-dot.github.io/Familien-Wandkalender/web/";
    static final String PREFS = "board";
    static final String KEY_LINK = "link";

    WebView web;
    TextToSpeech tts;
    boolean ttsReady = false;
    final Handler main = new Handler(Looper.getMainLooper());
    boolean loadFailed = false;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        Window w = getWindow();
        w.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
                | WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
                | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
        if (Build.VERSION.SDK_INT >= 27) { setShowWhenLocked(true); setTurnScreenOn(true); }
        w.setStatusBarColor(Color.BLACK);
        w.setNavigationBarColor(Color.BLACK);

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.rgb(28, 26, 46));
        web = new WebView(this);
        web.setBackgroundColor(Color.rgb(28, 26, 46));
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        setContentView(root);
        fullscreen();

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);   // Gong ohne vorheriges Antippen
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        s.setTextZoom(100);
        web.addJavascriptInterface(new Bridge(), "AndroidApp");
        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                return false;   // alles in der App lassen
            }
            @Override
            public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
                if (r.isForMainFrame()) { loadFailed = true; retryLater(); }
            }
            @Override
            public void onPageFinished(WebView v, String url) {
                if (!loadFailed) return;
                loadFailed = false;
            }
            @Override
            public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
                recreate();   // Seite abgestürzt: einfach neu aufbauen
                return true;
            }
        });

        tts = new TextToSpeech(this, status -> {
            if (status == TextToSpeech.SUCCESS) {
                int r = tts.setLanguage(Locale.GERMANY);
                ttsReady = r != TextToSpeech.LANG_MISSING_DATA && r != TextToSpeech.LANG_NOT_SUPPORTED;
                tts.setSpeechRate(0.95f);
            }
        });

        String link = prefs().getString(KEY_LINK, "");
        if (link.isEmpty()) askLink(false); else load(link);
    }

    SharedPreferences prefs() { return getSharedPreferences(PREFS, MODE_PRIVATE); }

    void load(String link) {
        try {
            web.loadUrl(PAGE + "?link=" + URLEncoder.encode(link, "UTF-8"));
        } catch (Exception e) {
            web.loadUrl(PAGE);
        }
    }

    void retryLater() {
        main.postDelayed(() -> {
            String link = prefs().getString(KEY_LINK, "");
            if (!link.isEmpty() && online()) load(link); else retryLater();
        }, 30000);
    }

    boolean online() {
        ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
        NetworkInfo n = cm == null ? null : cm.getActiveNetworkInfo();
        return n != null && n.isConnected();
    }

    static boolean validLink(String l) {
        return l.matches("^https://script\\.google\\.com/macros/s/[^/?#]+/exec\\?k=[^&\\s#]+.*$");
    }

    void askLink(boolean cancelable) {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        int p = (int) (20 * getResources().getDisplayMetrics().density);
        box.setPadding(p, p / 2, p, 0);
        TextView info = new TextView(this);
        info.setText("Füge deinen Board-Link ein (die Adresse, mit der du das Board im Browser öffnest, "
                + "endet auf …/exec?k=…). Er wird nur auf diesem Gerät gespeichert.");
        box.addView(info);
        EditText in = new EditText(this);
        in.setHint("https://script.google.com/macros/s/…/exec?k=…");
        in.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        in.setText(prefs().getString(KEY_LINK, ""));
        box.addView(in);
        AlertDialog d = new AlertDialog.Builder(this)
                .setTitle("Board-Link")
                .setView(box)
                .setCancelable(cancelable)
                .setPositiveButton("Speichern", null)
                .setNegativeButton(cancelable ? "Abbrechen" : "Beenden", (x, y) -> { if (!cancelable) finish(); })
                .create();
        d.setOnShowListener(x -> d.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v -> {
            String l = in.getText().toString().trim();
            if (!validLink(l)) {
                Toast.makeText(this, "Das ist kein Board-Link (…/exec?k=…)", Toast.LENGTH_LONG).show();
                return;
            }
            prefs().edit().putString(KEY_LINK, l).apply();
            d.dismiss();
            fullscreen();
            load(l);
        }));
        d.show();
    }

    void menu() {
        new AlertDialog.Builder(this)
                .setTitle("Wandkalender")
                .setItems(new String[]{"Neu laden", "Board-Link ändern", "App beenden"}, (x, i) -> {
                    if (i == 0) { web.clearCache(false); String l = prefs().getString(KEY_LINK, ""); if (!l.isEmpty()) load(l); }
                    else if (i == 1) askLink(true);
                    else finish();
                })
                .setOnDismissListener(x -> fullscreen())
                .show();
    }

    @Override
    public boolean onKeyDown(int code, KeyEvent e) {
        if (code == KeyEvent.KEYCODE_BACK) { menu(); return true; }
        return super.onKeyDown(code, e);
    }

    @Override
    public void onBackPressed() { menu(); }

    void fullscreen() {
        Window w = getWindow();
        if (Build.VERSION.SDK_INT >= 30) {
            w.setDecorFitsSystemWindows(false);
            WindowInsetsController c = w.getInsetsController();
            if (c != null) {
                c.hide(WindowInsets.Type.statusBars() | WindowInsets.Type.navigationBars());
                c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            }
        } else {
            w.getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                    | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                    | View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                    | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
        }
    }

    @Override
    public void onWindowFocusChanged(boolean has) {
        super.onWindowFocusChanged(has);
        if (has) fullscreen();
    }

    @Override
    protected void onResume() { super.onResume(); web.onResume(); fullscreen(); }

    @Override
    protected void onPause() { super.onPause(); /* WebView läuft weiter, damit Erinnerungen kommen */ }

    @Override
    protected void onDestroy() {
        if (tts != null) tts.shutdown();
        web.destroy();
        super.onDestroy();
    }

    /** Von der Board-Seite aus aufrufbar: window.AndroidApp.… */
    class Bridge {
        @JavascriptInterface
        public boolean speak(String text) {
            if (!ttsReady || text == null) return false;
            tts.speak(text, TextToSpeech.QUEUE_ADD, null, "board" + System.nanoTime());
            return true;
        }
        @JavascriptInterface
        public boolean canSpeak() { return ttsReady; }

        @JavascriptInterface
        public void stopSpeaking() { if (tts != null) tts.stop(); }

        /** Abdunkeln: echte Displayhelligkeit runter (und wieder hoch). */
        @JavascriptInterface
        public void setDim(boolean on) {
            main.post(() -> {
                WindowManager.LayoutParams lp = getWindow().getAttributes();
                lp.screenBrightness = on ? 0.01f : WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE;
                getWindow().setAttributes(lp);
            });
        }

        @JavascriptInterface
        public void menu() { main.post(MainActivity.this::menu); }

        @JavascriptInterface
        public String version() {
            try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionName; }
            catch (Exception e) { return ""; }
        }
    }
}
