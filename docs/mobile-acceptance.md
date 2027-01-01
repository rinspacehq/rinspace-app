# 移动端验收截图

2026 年 11 月 28 日模拟器验收。点击截图可查看原图。

## Android · Pixel 6（API 35）

依次为冷启动进入里世界、切换到表世界、按系统返回键回到里世界。[Android 验收记录](https://github.com/rinspacehq/rinspace-app/actions/runs/46139374496)

<p>
  <a href="screenshots/2026-11-28/android-cold-start.png"><img src="screenshots/2026-11-28/android-cold-start.png" width="240" alt="Android 冷启动进入里世界，显示热门动态"></a>
  <a href="screenshots/2026-11-28/android-outer-world.png"><img src="screenshots/2026-11-28/android-outer-world.png" width="240" alt="Android 切换到表世界，显示首页文章列表"></a>
  <a href="screenshots/2026-11-28/android-system-back.png"><img src="screenshots/2026-11-28/android-system-back.png" width="240" alt="Android 按系统返回键回到里世界，重新显示热门动态"></a>
</p>

## iOS · iPhone 17

安装后启动 App，确认里世界的动态、图片和窄屏导航正常显示。[iOS 验收记录](https://github.com/rinspacehq/rinspace-app/actions/runs/46140056654)

<p>
  <a href="screenshots/2026-11-28/ios-cold-start.png"><img src="screenshots/2026-11-28/ios-cold-start.png" width="240" alt="iPhone 17 冷启动进入里世界，显示热门动态及图片"></a>
</p>

## 0.2.22 预览版写作检查

表世界的创作按钮对访客打开原生登录页。登录后从创作菜单选择文章或书籍和源码格式，进入对应 TeXlyre 项目。里世界保留推文入口。创作中心可以续写草稿，作者也可以从详情编辑已有作品。

隔离浏览器已用六种模板验证中文输入、保存和刷新，LaTeX 与 Typst 验证了数学快捷键。Markdown 书使用原有目录，模板首章的章名和正文分开核对。手机可视区域为 360 × 425 像素时，正文滚动区约 378 像素。

正式版仍需在 Android 和 iOS 真机验证输入法、图片、切号、进程回收、断网恢复、跨设备接续和发布。安装预览版前保留原有设备草稿。
