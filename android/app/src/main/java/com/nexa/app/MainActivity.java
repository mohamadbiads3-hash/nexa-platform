package com.nexa.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.DownloadManager;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.os.Environment;
import android.webkit.PermissionRequest;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.ProgressBar;
import android.widget.Toast;

/* NEXA Android: the same NEXA platform (same UI, same features) inside a native WebView shell. */
public class MainActivity extends Activity {

  private static final String START_URL = "https://nexa-platform-gti9.onrender.com/";
  private static final int REQ_FILE = 1001;
  private static final int REQ_MIC = 1002;

  private WebView web;
  private ProgressBar bar;
  private ValueCallback<Uri[]> fileCallback;
  private PermissionRequest micRequest;
  private long lastBack = 0;

  @SuppressLint("SetJavaScriptEnabled")
  @Override
  protected void onCreate(Bundle state) {
    super.onCreate(state);

    FrameLayout root = new FrameLayout(this);
    web = new WebView(this);
    web.setLayoutParams(new FrameLayout.LayoutParams(
        FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
    root.addView(web);
    bar = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
    bar.setMax(100);
    FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(
        FrameLayout.LayoutParams.MATCH_PARENT, (int) (getResources().getDisplayMetrics().density * 3));
    lp.gravity = android.view.Gravity.TOP;
    root.addView(bar, lp);
    setContentView(root);

    WebSettings s = web.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setDatabaseEnabled(true);
    s.setMediaPlaybackRequiresUserGesture(false);
    s.setAllowFileAccess(true);
    s.setAllowContentAccess(true);
    s.setLoadWithOverviewMode(true);
    s.setUseWideViewPort(true);
    s.setSupportZoom(false);
    s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
    s.setUserAgentString(s.getUserAgentString() + " NEXAAndroid/1.0");

    web.setWebViewClient(new WebViewClient() {
      @Override
      public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest req) {
        Uri u = req.getUrl();
        String scheme = u.getScheme() == null ? "" : u.getScheme();
        String host = u.getHost() == null ? "" : u.getHost();
        if ("http".equals(scheme) || "https".equals(scheme)) {
          if (host.endsWith("onrender.com") || host.equals("localhost") || host.equals("127.0.0.1")) return false;
          try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (ActivityNotFoundException e) {}
          return true;
        }
        if ("about".equals(scheme) || "blob".equals(scheme) || "data".equals(scheme) || "file".equals(scheme)) return false;
        try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception e) {}
        return true;
      }
    });

    web.setWebChromeClient(new WebChromeClient() {
      @Override
      public void onProgressChanged(WebView v, int p) {
        bar.setProgress(p);
        bar.setVisibility(p >= 100 ? ProgressBar.GONE : ProgressBar.VISIBLE);
      }

      @Override
      public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams params) {
        if (fileCallback != null) fileCallback.onReceiveValue(null);
        fileCallback = cb;
        try {
          Intent i = new Intent(Intent.ACTION_GET_CONTENT);
          i.addCategory(Intent.CATEGORY_OPENABLE);
          i.setType("*/*");
          i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
          startActivityForResult(Intent.createChooser(i, "اختر ملفاً"), REQ_FILE);
        } catch (Exception e) {
          fileCallback = null;
          return false;
        }
        return true;
      }

      @Override
      public void onPermissionRequest(final PermissionRequest request) {
        boolean wantsMic = false;
        for (String r : request.getResources()) if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r)) wantsMic = true;
        if (!wantsMic) { request.deny(); return; }
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
          request.grant(request.getResources());
        } else {
          micRequest = request;
          requestPermissions(new String[] { Manifest.permission.RECORD_AUDIO }, REQ_MIC);
        }
      }
    });

    web.setDownloadListener((url, ua, cd, mime, size) -> {
      try {
        DownloadManager.Request r = new DownloadManager.Request(Uri.parse(url));
        r.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
        r.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, URLUtil.guessFileName(url, cd, mime));
        ((DownloadManager) getSystemService(DOWNLOAD_SERVICE)).enqueue(r);
        Toast.makeText(this, "بدأ التنزيل", Toast.LENGTH_SHORT).show();
      } catch (Exception e) {
        try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url))); } catch (Exception x) {}
      }
    });

    if (state == null) web.loadUrl(START_URL);
    else web.restoreState(state);
  }

  @Override
  protected void onActivityResult(int req, int res, Intent data) {
    if (req == REQ_FILE) {
      if (fileCallback == null) return;
      Uri[] uris = null;
      if (res == RESULT_OK && data != null) {
        if (data.getClipData() != null) {
          int n = data.getClipData().getItemCount();
          uris = new Uri[n];
          for (int i = 0; i < n; i++) uris[i] = data.getClipData().getItemAt(i).getUri();
        } else if (data.getData() != null) {
          uris = new Uri[] { data.getData() };
        }
      }
      fileCallback.onReceiveValue(uris);
      fileCallback = null;
      return;
    }
    super.onActivityResult(req, res, data);
  }

  @Override
  public void onRequestPermissionsResult(int req, String[] perms, int[] results) {
    if (req == REQ_MIC) {
      if (micRequest != null) {
        if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) micRequest.grant(micRequest.getResources());
        else micRequest.deny();
        micRequest = null;
      }
      return;
    }
    super.onRequestPermissionsResult(req, perms, results);
  }

  @Override
  public void onBackPressed() {
    if (web.canGoBack()) { web.goBack(); return; }
    long now = System.currentTimeMillis();
    if (now - lastBack < 2000) { super.onBackPressed(); return; }
    lastBack = now;
    Toast.makeText(this, "اضغط مرة أخرى للخروج", Toast.LENGTH_SHORT).show();
  }

  @Override
  protected void onSaveInstanceState(Bundle out) {
    super.onSaveInstanceState(out);
    web.saveState(out);
  }

  @Override
  protected void onDestroy() {
    if (web != null) web.destroy();
    super.onDestroy();
  }
}
