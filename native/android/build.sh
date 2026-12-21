#!/bin/sh
set -eu
: "$JAVA_HOME" "$ANDROID_JAR" "$BUILD_TOOLS" "$OCERA_KEYSTORE"
export PATH="$JAVA_HOME/bin:$PATH"
dest="$1"
stage=$(mktemp -d "$2"/apk.XXXXXX)
mkdir -p "$stage/res/drawable-nodpi" "$stage/classes"
cp public/icon-512.png "$stage/res/drawable-nodpi/ocera.png"
"$BUILD_TOOLS/aapt2" compile --dir "$stage/res" -o "$stage/res.zip"
"$BUILD_TOOLS/aapt2" link --manifest native/android/AndroidManifest.xml -I "$ANDROID_JAR" -A dist -o "$stage/app.apk" "$stage/res.zip"
javac --release 8 -classpath "$ANDROID_JAR" -d "$stage/classes" native/android/Main.java
"$BUILD_TOOLS/d8" --lib "$ANDROID_JAR" --min-api 26 --output "$stage" "$stage"/classes/studio/ocera/writer/*.class
(cd "$stage" && zip -q app.apk classes.dex)
"$BUILD_TOOLS/zipalign" -f 4 "$stage/app.apk" "$stage/aligned.apk"
if [ ! -f "$OCERA_KEYSTORE" ]; then
 keytool -genkeypair -keystore "$OCERA_KEYSTORE" -storepass android -alias androiddebugkey -keyalg RSA -keysize 2048 -validity 5000 -dname 'CN=Ocera Local Test'
fi
"$BUILD_TOOLS/apksigner" sign --ks "$OCERA_KEYSTORE" --ks-pass pass:android --out "$dest" "$stage/aligned.apk"
"$BUILD_TOOLS/apksigner" verify --verbose "$dest"
