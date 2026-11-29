# 芥子环 App

芥子环的 iOS 与 Android 客户端。两个世界的首页、推文会话、文章阅读、书籍详情、章节阅读和 Markdown 写作使用原生界面。公开内容支持本机恢复，App 记住上次访问的世界。手机使用底栏访问首页、搜索和通知，宽屏使用左侧导航。点击「首页」回到当前世界的首页，已在首页时点击可切换世界。点击账户入口或右滑打开侧栏，左滑收起。

- 技术栈为 React Native 0.88、Expo SDK 58 和 TypeScript。
- Android 应用 ID 和 iOS bundle ID 为 `com.rinspace.app`。
- 运行时使用 `https://rinspace.com`。同站页面在 App 内打开，外链交给系统。原生账户使用芥子环 SSO 和 Mastodon OAuth，通过系统授权页登录。原生授权需要里世界服务支持 `com.rinspace.app://oauth` 的登录续接。

[查看移动端验收截图](docs/mobile-acceptance.md)

## 开发

使用 Node.js 22.22.3。Android 开发需要 JDK 17 和 Android SDK，iOS 开发需要 macOS 和与 SDK 58 兼容的 Xcode。

```sh
npm ci
npm test
npm run typecheck
npm run android
npm run ios
```

## 手机授权和系统入口

- 表世界使用芥子环 Identity 的 `rinspace-mobile-app` 客户端。里世界使用 Mastodon OAuth。两个登录都经系统浏览器完成。
- Android App Links 使用官方签名指纹。iOS Universal Links 需要 Apple Team ID 和站点关联文件。
- 回复推送需要在发布环境配置 Expo 项目、FCM 和 APNs。构建使用 `RINSPACE_EAS_PROJECT_ID`、`RINSPACE_ANDROID_GOOGLE_SERVICES_FILE` 与 `RINSPACE_IOS_TEAM_ID`。Mastodon 的设备注册和投递由部署配置启用。

## Android 更新与发布

Android App 启动或回到前台后会定期从芥子环官网检查更新。官网不可达时可通过 GitHub Release 检查。发现新版本时会在首页提醒，用户可以下载、稍后处理或跳过该版本。跳过后，下一个版本才会自动提醒。访客和已登录用户也可以在左侧栏打开「关于 App」，手动检查和下载。预览版会检查签名预览和正式版。正式版只接收正式发行。更新核对版本号、APK 摘要和签名来源，通过系统浏览器下载，由 Android 安装器完成签名验证和覆盖安装。

主线检查和手动工作流都能生成供开发验证的 APK。正式版本在真机完成窄屏页面和安装升级验收后，通过 `Android APK` 工作流从 `main` 发布。勾选 `publish` 时，工作流使用 `android-release` 环境中的 `ANDROID_KEYSTORE_BASE64`、`ANDROID_KEYSTORE_PASSWORD`、`ANDROID_KEY_ALIAS` 和 `ANDROID_KEY_PASSWORD`。签名证书须与上一正式版一致。

[芥子环下载页](https://rinspace.com/download) 提供国内 APK 下载。[GitHub Releases](https://github.com/rinspacehq/rinspace-app/releases) 提供同一份 APK、SHA-256 和构建记录。开发验证产物在对应的 Actions 工作流中下载。

预览 APK 使用 `Android APK` 工作流的主线构建通过受保护的环境签名。模拟器验收使用同一份签名 APK，通过后以 GitHub 预发行版提供。

## 许可

芥子环 App 自有源码使用 [`AGPL-3.0-only`](LICENSE)，采用 Rinspace Web 的相同许可证文本。依赖和官方图标的归属单独记录在 [第三方声明](THIRD_PARTY_NOTICES.md) 中。
