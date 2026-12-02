# 下厨手记

手机和电脑都可以用原先的个人口令打开[云端下厨手记](https://cookbook-web-production-e7157576.up.railway.app/app)。云端是日常收录入口。

本机仍可独立运行，数据与云端分别保存。

```sh
npm ci
npm start
```

需要 Node.js 24。打开 http://127.0.0.1:8783/app ，首次设置自己的私人口令。

- [本地使用说明](docs/本地使用说明.md)：手机访问、数据与备份。
- [本地实现与后续接入](docs/本地实现与后续接入.md)：代码结构、API 边界及下一步。
- [Railway 云端试用](docs/Railway云端试用.md)：远程网址、持久存储和手机试用。
- [已有产品需求](产品需求.md)、[视觉规范](docs/design/visual-style.md)。

当前支持贴整理文字收录、搜索分类、最近想试、做后手记和照片、日历、方子版本。厨房 AI 聊天待配置 API 后接入。文字整理采用有限规则解析，原帖链接用于跳转，不自动抓取视频或网页。

验证：`npm test`。备份：`npm run backup`。
