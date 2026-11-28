# 芥子环 App

芥子环的 iOS 与 Android 客户端。首个开发版本使用线上窄屏网页，从与已有 PWA 相同的里世界 Explore 启动。表世界、里世界、Milkdown 和 PDF Reader 都沿用官网入口。

- 技术栈为 React Native 0.88、Expo SDK 58 和 TypeScript。
- Android 应用 ID 和 iOS bundle ID 为 `com.rinspace.app`。
- 运行时使用 `https://rinspace.com`。同站页面在当前会话中打开，外链交给系统。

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

## Android 发布

主线检查和手动工作流都能生成供开发验证的 APK。正式版本在真机完成窄屏页面和安装升级验收后，通过 `Android APK` 工作流从 `main` 发布。勾选 `publish` 时，工作流使用 `android-release` 环境中的 `ANDROID_KEYSTORE_BASE64`、`ANDROID_KEYSTORE_PASSWORD`、`ANDROID_KEY_ALIAS` 和 `ANDROID_KEY_PASSWORD`。签名证书须与上一正式版一致。

[GitHub Releases](https://github.com/rinspacehq/rinspace-app/releases) 提供正式签名 APK、SHA-256 和构建记录。开发验证产物在对应的 Actions 工作流中下载。

预览 APK 使用 `Android APK` 工作流的主线构建通过受保护的环境签名。模拟器验收使用同一份签名 APK，通过后以 GitHub 预发行版提供。

## 许可

芥子环 App 自有源码使用 [`AGPL-3.0-only`](LICENSE)，采用 Rinspace Web 的相同许可证文本。依赖和官方图标的归属单独记录在 [第三方声明](THIRD_PARTY_NOTICES.md) 中。
