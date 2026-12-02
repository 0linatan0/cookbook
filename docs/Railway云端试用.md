# Railway 云端试用

试用环境使用单个 Node.js 24 服务，手机和电脑从同一 HTTPS 网址进入。菜谱、来源和手记写入 SQLite，照片写入同一块持久盘的 `photos/`。现有本地版可以独立使用。

## 当前使用入口

在手机或电脑上打开[云端下厨手记](https://cookbook-web-production-e7157576.up.railway.app/app)，用原先在 Mac 本地版设置的个人口令登录。2026 年 12 月 2 日迁入 5 道菜、6 个方子版本。迁移时本地库没有下厨记录或照片。以后通过这个网址收录的内容写入云端。Mac 的本地实例和迁移备份各自独立。

本次迁移前的本地快照位于 `backups/2026-12-02T09-30-11-584Z/`。此前的云端黑芝麻糊样例、手记和测试图归档在持久盘的 `/data/backups/trial-before-2026-12-02T09-30-11-584Z/`。

## 首次部署

1. 在自己的 Railway 工作区创建试用项目并添加一个空服务。为服务挂载一块持久盘，例如挂载到 `/data`。保留一个副本。
2. 在服务的 Networking 中生成 Railway 域名。设置私有服务变量 `COOKBOOK_INITIAL_PASSWORD`，使用密码管理器生成的独立试用口令（8 至 200 字符）。应用读取平台提供的 `PORT`、`RAILWAY_PUBLIC_DOMAIN` 和 `RAILWAY_VOLUME_MOUNT_PATH`。
3. 用 Railway CLI 在本项目目录关联该试用服务，在服务的 Deploy 设置里把启动命令设为 `node services/cookbook-api/main.mjs`、健康检查路径设为 `/healthz`，然后运行 `railway up`。平台用 Railpack 根据项目的 Node 版本约束和锁文件安装依赖。首次启动只在空库里初始化口令。登录成功后可以移除该变量，重启会沿用库里保存的口令。
4. 在手机上通过流量打开平台域名的 `/app`，用试用口令登录，收录一条测试菜谱，记一句反馈并加一张测试照片。重启云端服务，再从同一网址核对菜谱、手记和照片。

上传范围由 `.railwayignore` 限定。构建只需要服务、网页、解析器、样式、迁移、备份脚本及 Node 配置。应用代码部署与菜谱数据迁移分别进行。云端部署和收录都无需模型 API Key。

## 转入日常使用

手机访问验证通过后，给本地服务做一份新的 `npm run backup` 快照。迁移前暂停本地收录，用另一块空持久盘或新服务恢复快照里的 `cookbook.sqlite` 和完整的 `photos/`，务必在启动服务前完成恢复。原备份保留在本机。登录恢复后的服务使用原本的个人口令，核对方子、下厨次数和照片后，再把日常入口切到这个网址。

云端也可通过 Railway SSH 在服务中运行 `npm run backup -- /data/backups/一个新的备份名`（若挂载点不同，替换路径），再将整份快照下载到另一处保存。迁移后的新增记录如需在 Mac 留存，应从云端导出新的快照。

[Railway 持久盘](https://docs.railway.com/volumes) · [免费试用和数据保留期限](https://docs.railway.com/pricing/free-plan)
