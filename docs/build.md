# 构建

Android 11+ / ARM64 独立 APK。界面为上游 React，核心为 CC Switch 4.0.49 原生 Rust；不需要 PRoot。版本与完整提交锁定在 native/upstream-manifest.json，许可证为 MIT。

测试和面向用户发布均使用 debug APK，保留 `android:debuggable=true`，用于通过已授权的 ADB / `run-as` 排查问题和备份私有目录。Android release 变体已禁用。此约定不影响 Rust 核心的 `cargo build --release` 或 Web 生产构建；功能、首次安装、覆盖升级、签名及资源完整性仍需验收。

Windows 已有环境：Node 24、JDK 21、Gradle 9.4.1、AGP 9.2.1、Android SDK 37、Build Tools 36.0.0；工具目录为 C:/AI-Projects/codex-android/.tooling。新版 WSL 使用 Ubuntu / cdx，Rust 与 NDK r29 缓存放在用户目录。

```powershell
cd C:\AI-Projects\codex-android\cc-switch-android
wsl.exe -d Ubuntu -u cdx --exec bash /mnt/c/AI-Projects/codex-android/cc-switch-android/tools/build-core.sh --offline
powershell.exe -NoProfile -ExecutionPolicy Bypass -File tools/build.ps1 -Offline -SkipCoreBuild
```

首次构建需安装 Rust stable、aarch64-linux-android target、libclang-dev 和 Android NDK；主机原生测试还需 libdbus-1-dev 与 pkg-config。build-core.sh 支持 ANDROID_NDK_HOME；默认使用既有 .tooling/downloads/android-ndk-r29-linux.zip。取消 --offline 下载缺少的依赖。整个流程不运行 clean，保留 Cargo/npm/Gradle 缓存。

```bash
bash tools/test-core.sh --offline
bash tools/native-notices.sh
```

源码已包含生成的 native/vendor 和许可证，不需要先克隆上游。更新基线时才运行 tools/sync-upstream-core.py，读取 ../references/cc-switch 并记录来源 hash 与平台替换。native-notices.sh 从缓存的 Cargo 锁定依赖收集版权，缺失的 workspace 许可证由已提交的 licenses/native 补齐。

随后 npm run build 和 Android assembleDebug / lintDebug / testDebugUnitTest 生成 APK。build.ps1 自动运行这些步骤；核心已构建时可使用 -SkipCoreBuild。只改原生库、Web 资源已构建且源码未变化时可使用 -SkipWebBuild；相应测试已通过且测试输入未变化时可使用 -SkipTests。可用 -Tooling 指定 Windows 工具目录；其中需包含 jdk21/、android-sdk/、gradle/，Node/npm 需在 PATH。脚本从 android/app/build/outputs/apk/debug/app-debug.apk 复制产物，输出为 ../builds/cc-switch-android/cc-switch-android-<版本>.apk，日志位于该输出目录的 logs/。

签名沿用本地 .tooling/cc-switch-android-user/debug.keystore。CCSWITCH_SIGNING_KEYSTORE、CCSWITCH_SIGNING_STORE_PASSWORD、CCSWITCH_SIGNING_KEY_ALIAS、CCSWITCH_SIGNING_KEY_PASSWORD 可指定其他本地密钥。debug 变体使用同一 local signingConfig，覆盖升级时须沿用已安装 APK 的签名，不能改用另一个自动生成的调试密钥。直接调用 Gradle 时也须设置这些签名环境变量；未指定 CCSWITCH_SIGNING_KEYSTORE 时产物不签名。源码不包含签名私钥或用户密钥。未签名的 Gradle 产物不能覆盖安装。

build.ps1 遇到显式指定但不存在的 CCSWITCH_SIGNING_KEYSTORE 会立即停止，要求恢复原有密钥；只有未指定该变量且默认密钥不存在的首次本地构建才会生成默认密钥。

浏览器预览：npm run dev。它不模拟真实 SAF 授权或文件写入成功。实机检查见 device-test.md。
