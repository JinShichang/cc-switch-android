# 项目约定

## Android 构建与发布

- 按用户决定，CCS 手机版仅维护和分发 debug APK，使用 `assembleDebug`，保留 `android:debuggable=true`，便于用户通过已授权的 ADB 和 `run-as` 排查问题、备份私有目录。
- 测试候选包和面向用户发布的 APK 均遵循此约定。除非用户明确改变要求，不要切换为不可调试的 release 变体，也不要将启用调试本身列为发布阻碍。功能回归、首次安装、覆盖升级、签名和资源完整性仍需按原流程验收。
- 保持既有包名和签名身份；debug 变体仍使用现有 `CCSWITCH_SIGNING_*` 密钥配置，不应退回另一个自动生成的调试密钥。不得因改变构建变体而要求用户卸载或清空数据。
- 此约定仅针对 Android APK 变体；Rust 核心仍可使用 `cargo build --release`，Web 资源仍可使用生产构建。
