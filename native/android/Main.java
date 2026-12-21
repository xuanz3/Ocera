package studio.ocera.writer;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.os.*;
import android.content.Intent;
import android.graphics.Insets;
import android.net.Uri;
import android.webkit.*;
import android.view.*;
import android.widget.Toast;
import java.io.*;
import java.nio.charset.StandardCharsets;

public class Main extends Activity {
 private WebView web;
 private static final String ROOT="https://appassets.androidplatform.net/";
 private ValueCallback<Uri[]> chooser;
 private String export;
 private static WebResourceResponse file(Activity context, WebResourceRequest r) {
   try {
    Uri uri = r.getUrl();
    if(!uri.toString().startsWith(ROOT)||!"GET".equals(r.getMethod()))throw new IOException();
    String name=uri.getPath().substring(1);
    if(name.isEmpty()) name="index.html";
    if(!name.matches("[A-Za-z0-9_./-]+")||name.contains(".."))throw new IOException();
    String type=MimeTypeMap.getSingleton().getMimeTypeFromExtension(MimeTypeMap.getFileExtensionFromUrl(name));
    if(name.endsWith(".js"))type="application/javascript";
    if(name.endsWith(".css"))type="text/css";
    if(name.endsWith(".webmanifest"))type="application/manifest+json";
    if(name.endsWith(".svg"))type="image/svg+xml";
    return new WebResourceResponse(type==null?"application/octet-stream":type,"utf-8",context.getAssets().open(name));
   }catch(Exception e){return new WebResourceResponse("text/plain","utf-8",404,"Not Found",null,new ByteArrayInputStream(new byte[0]));}
 }
 public final class Files {
   @JavascriptInterface public void save(String title,String data) {
    runOnUiThread(()->{
     if(export!=null||!ROOT.equals(web.getUrl())||data==null)return;
     export=data;
     Intent i=new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("application/octet-stream");
     i.putExtra(Intent.EXTRA_TITLE,title);
     try{startActivityForResult(i,2);}catch(Exception e){export=null;error();}
    });
   }
 }
 private void error(){Toast.makeText(this,"Ocera · 文件操作未完成",Toast.LENGTH_LONG).show();}
 @SuppressLint("SetJavaScriptEnabled") public void onCreate(Bundle state){
  super.onCreate(state);
  web=new WebView(this);
  if(Build.VERSION.SDK_INT>=30){
    getWindow().setDecorFitsSystemWindows(false);
    web.setOnApplyWindowInsetsListener((v,insets)->{
      Insets b=insets.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout()|WindowInsets.Type.ime());
      ViewGroup.MarginLayoutParams lp=(ViewGroup.MarginLayoutParams)v.getLayoutParams();
      lp.setMargins(b.left,b.top,b.right,b.bottom);v.setLayoutParams(lp);
      return WindowInsets.CONSUMED;
    });
  }
  setContentView(web);
  WebSettings s=web.getSettings();
  s.setJavaScriptEnabled(true);s.setDomStorageEnabled(true);s.setAllowFileAccess(false);s.setAllowContentAccess(false);
  s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
  web.addJavascriptInterface(new Files(),"OceraFiles");
  web.setWebViewClient(new WebViewClient(){
    public boolean shouldOverrideUrlLoading(WebView view,WebResourceRequest r){return !ROOT.equals(r.getUrl().toString());}
    public WebResourceResponse shouldInterceptRequest(WebView view,WebResourceRequest r){return file(Main.this,r);}
  });
  web.setWebChromeClient(new WebChromeClient(){
    public boolean onShowFileChooser(WebView v,ValueCallback<Uri[]> result,FileChooserParams p){
     if(chooser!=null)chooser.onReceiveValue(null);chooser=result;
     try{startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*"),1);}
     catch(Exception e){chooser.onReceiveValue(null);chooser=null;error();}
     return true;
    }
  });
  web.loadUrl(ROOT);
 }
 protected void onActivityResult(int code,int result,Intent data){
  super.onActivityResult(code,result,data);
  Uri uri=result==RESULT_OK&&data!=null?data.getData():null;
  if(uri!=null&&!"content".equals(uri.getScheme()))uri=null;
  if(code==1&&chooser!=null){chooser.onReceiveValue(uri==null?null:new Uri[]{uri});chooser=null;}
  if(code==2){
   String payload=export;export=null;
   if(uri!=null&&payload!=null){final Uri out=uri;new Thread(()->{
    try(OutputStream stream=getContentResolver().openOutputStream(out,"wt")){stream.write(payload.getBytes(StandardCharsets.UTF_8));}
    catch(Exception ex){runOnUiThread(this::error);}
   }).start();}
  }
 }
 protected void onPause(){web.evaluateJavascript("window.dispatchEvent(new Event('pagehide'))",null);super.onPause();}
 public void onBackPressed(){web.evaluateJavascript("(()=>{let d=document.querySelector('dialog[open]');if(d){d.dispatchEvent(new Event('cancel',{cancelable:true}));return true}return false})()",value->{if(!"true".equals(value))moveTaskToBack(true);});}
}
