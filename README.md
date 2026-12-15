# CC Switch Android

<table>
  <tr>
    <td width="33%"><a href="img/1.jpg"><img src="img/1.jpg" alt="CC Switch 与 Codex Android" width="100%"></a></td>
    <td width="33%"><a href="img/2.jpg"><img src="img/2.jpg" alt="Codex 供应商列表" width="100%"></a></td>
    <td width="33%"><a href="img/3.jpg"><img src="img/3.jpg" alt="添加自定义供应商" width="100%"></a></td>
  </tr>
  <tr>
    <td><a href="img/4.jpg"><img src="img/4.jpg" alt="模型与思考等级配置" width="100%"></a></td>
    <td><a href="img/5.jpg"><img src="img/5.jpg" alt="auth.json 与 config.toml 编辑" width="100%"></a></td>
    <td><a href="img/6.jpg"><img src="img/6.jpg" alt="MCP、Skills、提示词及其他功能入口" width="100%"></a></td>
  </tr>
  <tr>
    <td><a href="img/7.jpg"><img src="img/7.jpg" alt="Codex Android 会话" width="100%"></a></td>
    <td><a href="img/8.jpg"><img src="img/8.jpg" alt="用量统计与趋势" width="100%"></a></td>
    <td><a href="img/9.jpg"><img src="img/9.jpg" alt="用量统计请求日志" width="100%"></a></td>
  </tr>
</table>

[**codex-desktop-android**](https://github.com/JinShichang/codex-desktop-android) 的**专属配套工具**，用于在手机上管理、切换 Codex 服务商与配置。

基于 [CC Switch 4.0.55](https://github.com/farion1231/cc-switch/releases/tag/v4.0.55) 的独立 Android APK，复用原版界面与 Rust 配置、认证、切换、路由、聚合和用量逻辑。支持 Android 11+ / ARM64。首次启动跟随系统语言，默认 100% 缩放，适配触控和用户手动横屏。

## 使用

1. 从 [Releases](../../releases) 下载 APK，并安装支持目录授权的 Codex Android 版本。
2. 点击「连接」，在系统文件选择器侧栏选择 Codex，授权整个 `.codex` 目录。
3. 添加供应商并点击「启用」，写入完成后重启 Codex 生效。切换前无需关闭 Codex。


<img src="img/ccswreadme.webp" width="100%" />



在设置中切换简体中文、繁体中文、英语、日语、韩语、德语、俄语和土耳其语，选择会保存在本机。连接 Codex 后，可在设置里查看目录授权。

直连、路由和聚合页共用桌面版供应商分组和操作规则。官方账号卡片显示可用的订阅额度与重置时间，点击刷新图标重新查询。托管账号按绑定关系查询，Codex 本机登录需要授权目录中可读取的登录凭据。第三方 API Key 不显示官方订阅额度。

「历史推理与ID过滤（解决不同源错误）」仅在路由选项卡下方显示。路由与聚合共用设置，直连时暂停过滤。启用时按提示解除后台限制。

构建方法见 [构建说明](docs/build.md)，对接要求见 [Codex 目录授权说明](docs/codex-provider-contract.md)。

## 致谢与许可

基于 [CC Switch](https://github.com/farion1231/cc-switch) 开发，遵循 [MIT 许可证](LICENSE)。上游版权及第三方许可见 [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt)。
