# Ocera 平台构建

这些命令以包含 package.json 的 Ocera 源码目录为工作目录。先完成 `npm ci` 和 `npm run build`，确认 dist 包含最新的 index.html、assets 和 sw.js。每次构建都使用新的临时输出路径，避免旧文件混入。平台程序打开独立窗口或系统 WebView，运行同一份前端。

## macOS 和 iOS

在安装了 Xcode 的 Mac 上运行。分别编译 Apple 芯片 Mac、Apple 芯片模拟器和 iOS 设备目标，再把 Intel 架构合入 Mac 版本。第二条构建脚本只对新的单架构构建运行一次。

```sh
stage=$(mktemp -d)
sh native/apple/build.sh "$stage"
sh native/apple/universal.sh "$stage"
codesign --verify --strict --all-architectures "$stage/macosx/Ocera.app"
```

macOS 使用 41971、iOS 使用 41972 的本机回环入口，由应用内的 Network 监听器直接读取资源包。页面不加载站外脚本。桌面和模拟器仅有本机签名。iphoneos 产物需要开发团队的有效签名和描述文件。没有申请证书或进行商店发布。

## Android

用 JDK、Android API 36 及 SDK 里的 [AAPT2](https://developer.android.com/tools/aapt2)、D8、zipalign 和 apksigner 运行[命令行构建](https://developer.android.com/build/building-cmdline)。设置 JAVA_HOME、ANDROID_JAR 和 BUILD_TOOLS 为实际的 JDK、android.jar 与构建工具目录。测试密钥仅供内部构建，未包含在发行文件中。

```sh
stage=$(mktemp -d)
export OCERA_KEYSTORE="$stage/debug.keystore"
sh native/android/build.sh "$stage/Ocera.apk" "$stage"
```

脚本会在指定路径没有密钥时生成 Android 调试密钥。请勿把正式签名密钥传给该脚本。要更新同一测试安装，需保留自己的测试密钥。反复用新密钥重建会影响原地升级。Android 程序在应用内解析 appassets.androidplatform.net 的静态资源，使用系统文档选择器读写文件。

## Windows 和 Linux

使用 [Go 工具链](https://go.dev/dl/)，不引入第三方 Go 模块。运行后每个平台各产生一份 amd64、一份 arm64 程序。脚本另生成用于对照的 macOS 本机服务程序，Mac 分发包使用 Swift 版。

```sh
stage=$(mktemp -d)
sh native/desktop/build.sh "$stage/bin" "$stage"
```

发布 Windows 和 Linux 测试程序时同时附上生成的 Go-LICENSE.txt 和工程根目录的 NOTICE.txt。程序仅在本机提供网页资源，优先打开系统浏览器的应用窗口。通过 `--serve` 可只启动本机静态服务进行资源检查。

## 版本核对

对各包内的 index.html、语言、样式、离线清单与工作线程逐字节核对。启动后先使用示例完成离线保存测试，再用普通项目的副本检查迁移。应用包不包含账号数据库。自托管的多人测试服务需另行启动，详见[应用说明](../README.md)。
