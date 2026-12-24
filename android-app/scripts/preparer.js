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
["android.permission.CAMERA", "android.permission.POST_NOTIFICATIONS", "android.permission.VIBRATE", "android.permission.WAKE_LOCK"].forEach(function (p) {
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
