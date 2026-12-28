/* Prépare le projet Android généré par « npx cap add android » (exécuté par GitHub Actions) :
 * permissions, canal de notification « alertes » (priorité max), signature, numéro de version, google-services.json. */
const fs = require("fs"), path = require("path");
const A = path.join(__dirname, "..", "android"), APP = path.join(A, "app");
const env = process.env, n = parseInt(env.GITHUB_RUN_NUMBER || "1", 10);
function lire(f) { return fs.readFileSync(f, "utf8"); }
function ecrire(f, t) { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t); }

// 1. google-services.json (configuration Firebase de l'app Android, depuis le secret GitHub)
if (env.GOOGLE_SERVICES_JSON) ecrire(path.join(APP, "google-services.json"), env.GOOGLE_SERVICES_JSON);
else { console.error("⛔ Secret GOOGLE_SERVICES_JSON manquant : pas de notifications possibles."); process.exit(1); }

// 2. Clé de signature (toujours la même : les mises à jour s'installent par-dessus)
if (env.ANDROID_KEYSTORE_B64) fs.writeFileSync(path.join(APP, "duocore.jks"), Buffer.from(env.ANDROID_KEYSTORE_B64.replace(/\s+/g, ""), "base64"));
else { console.error("⛔ Secret ANDROID_KEYSTORE_B64 manquant : lancez d'abord l'action « Android : créer la clé »."); process.exit(1); }

// 3. Permissions + canal par défaut des notifications
const mf = path.join(APP, "src", "main", "AndroidManifest.xml");
let m = lire(mf);
["android.permission.CAMERA", "android.permission.POST_NOTIFICATIONS", "android.permission.VIBRATE", "android.permission.WAKE_LOCK", "android.permission.REQUEST_INSTALL_PACKAGES"].forEach(function (p) {
  if (m.indexOf(p) < 0) m = m.replace("</manifest>", '    <uses-permission android:name="' + p + '" />\n</manifest>');
});
if (m.indexOf("default_notification_channel_id") < 0)
  m = m.replace("<application", '<application').replace(/(<application[^>]*>)/, '$1\n        <meta-data android:name="com.google.firebase.messaging.default_notification_channel_id" android:value="alertes" />\n        <meta-data android:name="com.google.firebase.messaging.default_notification_icon" android:resource="@mipmap/ic_launcher" />');
ecrire(mf, m);

// 4. Activité principale : crée le canal « Alertes DuoCore » (son, vibration, écran verrouillé, priorité max) dès l'ouverture
const pkg = "com.mimoservices.duocore", act = path.join(APP, "src", "main", "java", ...pkg.split("."), "MainActivity.java");
ecrire(act, `package ${pkg};

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.os.Build;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(MajApkPlugin.class);   // 🔄 mise à jour de l'app depuis l'app (avant super.onCreate)
        super.onCreate(savedInstanceState);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel c = new NotificationChannel("alertes", "Alertes DuoCore", NotificationManager.IMPORTANCE_HIGH);
            c.setDescription("Demandes, validations, publications, anomalies");
            c.enableVibration(true);
            c.setVibrationPattern(new long[] { 0, 300, 150, 300, 150, 500 });
            c.enableLights(true);
            c.setLockscreenVisibility(android.app.Notification.VISIBILITY_PUBLIC);
            c.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION),
                new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
            NotificationManager nm = getSystemService(NotificationManager.class);
            if (nm != null) nm.createNotificationChannel(c);
        }
    }
}
`);

// 4 bis. Module « MajApk » : version installée + téléchargement de la nouvelle version et ouverture de l'installateur Android
ecrire(path.join(path.dirname(act), "MajApkPlugin.java"), `package ${pkg};

import android.app.DownloadManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageInfo;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;

@CapacitorPlugin(name = "MajApk")
public class MajApkPlugin extends Plugin {
    @PluginMethod
    public void version(PluginCall call) {
        try {
            Context ctx = getContext();
            PackageInfo pi = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0);
            JSObject r = new JSObject();
            r.put("code", Build.VERSION.SDK_INT >= 28 ? pi.getLongVersionCode() : pi.versionCode);
            r.put("nom", pi.versionName);
            r.put("autorise", Build.VERSION.SDK_INT < 26 || ctx.getPackageManager().canRequestPackageInstalls());
            call.resolve(r);
        } catch (Exception e) { call.reject(e.getMessage()); }
    }

    @PluginMethod
    public void installer(PluginCall call) {
        final String url = call.getString("url");
        if (url == null || url.isEmpty()) { call.reject("Adresse de l'APK manquante"); return; }
        final Context ctx = getContext();
        if (Build.VERSION.SDK_INT >= 26 && !ctx.getPackageManager().canRequestPackageInstalls()) {
            Intent i = new Intent(android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + ctx.getPackageName()));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(i);
            JSObject r = new JSObject(); r.put("etat", "autorisation"); call.resolve(r); return;
        }
        File dir = ctx.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
        final File f = new File(dir, "DuoCore-maj.apk");
        if (f.exists()) f.delete();
        final DownloadManager dm = (DownloadManager) ctx.getSystemService(Context.DOWNLOAD_SERVICE);
        DownloadManager.Request rq = new DownloadManager.Request(Uri.parse(url))
            .setTitle("DuoCore : mise à jour")
            .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE)
            .setDestinationUri(Uri.fromFile(f))
            .setMimeType("application/vnd.android.package-archive");
        final long id = dm.enqueue(rq);
        BroadcastReceiver br = new BroadcastReceiver() {
            @Override
            public void onReceive(Context c, Intent it) {
                if (it.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1) != id) return;
                try { c.unregisterReceiver(this); } catch (Exception e) {}
                boolean ok = false;
                Cursor cu = dm.query(new DownloadManager.Query().setFilterById(id));
                if (cu != null) { if (cu.moveToFirst()) ok = cu.getInt(cu.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS)) == DownloadManager.STATUS_SUCCESSFUL; cu.close(); }
                JSObject ev = new JSObject(); ev.put("ok", ok);
                notifyListeners("majTelechargee", ev);
                if (!ok) return;
                Uri u = FileProvider.getUriForFile(c, c.getPackageName() + ".fileprovider", f);
                Intent ins = new Intent(Intent.ACTION_VIEW);
                ins.setDataAndType(u, "application/vnd.android.package-archive");
                ins.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                c.startActivity(ins);
            }
        };
        IntentFilter flt = new IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE);
        if (Build.VERSION.SDK_INT >= 33) ctx.registerReceiver(br, flt, Context.RECEIVER_EXPORTED); else ctx.registerReceiver(br, flt);
        JSObject r = new JSObject(); r.put("etat", "telechargement"); call.resolve(r);
    }
}
`);

// 5. Version (numéro de compilation GitHub) + signature release
const bg = path.join(APP, "build.gradle");
let g = lire(bg);
g = g.replace(/versionCode\s+\d+/, "versionCode " + n).replace(/versionName\s+"[^"]*"/, 'versionName "1.0.' + n + '"');
if (g.indexOf("signingConfigs") < 0) {
  g = g.replace(/(\n\s*buildTypes\s*\{)/, `
    signingConfigs {
        release {
            storeFile file("duocore.jks")
            storePassword System.getenv("ANDROID_KEY_PASSWORD")
            keyAlias "duocore"
            keyPassword System.getenv("ANDROID_KEY_PASSWORD")
        }
    }$1`);
  g = g.replace(/(buildTypes\s*\{\s*release\s*\{)/, "$1\n            signingConfig signingConfigs.release");
}
ecrire(bg, g);
console.log("✅ Projet Android préparé (version 1.0." + n + ")");
