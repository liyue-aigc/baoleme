# 爆了么 · 从源码启动

[回到使用教程](../README.md) · [English](../README.en.md) · [日本語](../README.ja.md) · [한국어](../README.ko.md)

## 常用命令 / Build from source

推荐 Node.js 24 和 npm。下列命令会下载依赖并启动开发版。无需把 Monid Key 写进环境变量、配置文件或命令行。

```sh
git clone https://github.com/liyue-aigc/baoleme.git
cd baoleme
npm ci
npm run dev
```

打开 [http://127.0.0.1:3000](http://127.0.0.1:3000)。本机的 Next.js 在根路径运行，命令行发行版与 Cloudflare 版使用 /topic。三者拥有独立的浏览器存储。

| 命令 | 作用 |
| --- | --- |
| `npm run typecheck` | 检查 TypeScript 类型 |
| `npm test` | 离线测试接口约束、收费确认、语言切换、翻译降级和安全策略 |
| `npm run build` 再 `npm start` | 构建并启动 Next.js 生产服务 |
| `npm run package:cli` | 构建不依赖运行时 npm 包的全局命令，生成 `dist/baoleme.tgz` 和 `dist/SHA256SUMS.txt` |
| `npm install -g ./dist/baoleme.tgz` | 在本机安装刚构建的版本 |
| `npm run build:cf` | 生成独立的 Cloudflare Worker 入口和前端静态文件 |

可选的浏览器测试使用 Python、Playwright 和 Chrome。在本机服务运行时分别执行 `python tests/ui_smoke.py`、`python tests/continuation_smoke.py`、`python tests/domestic_smoke.py` 和 `python tests/creators_smoke.py`，所有 Monid 请求都会在测试浏览器内拦截。`BENCH_URL` 可以指定其他测试地址。

## 修改与自部署

- `lib/i18n.ts` 和 `lib/translations.json` 管理界面翻译，简体中文为源文案，翻译数组的顺序为英语、日语、韩语。添加文案时保留插值占位符。
- `lib/local-translation.ts` 只使用浏览器本地语言能力。翻译结果保存在内存，原始内容留在浏览器数据库。测试可用模拟浏览器接口，无需下载语言包。
- `app/api/monid/[action]/route.ts` 处理同源请求。`lib/monid` 负责转发、报价、费用上限和字段归一化。请勿输出真实请求头、API 凭证或工作区信息。
- [Cloudflare 配置和上线流程](./cloudflare.md) 记录了官方站点的配置。自行部署时修改 `wrangler.jsonc` 中的 Worker 名称与三个限流命名空间、`cloudflare/worker.ts` 的主机名，并仅绑定自己控制的域名。不要覆盖现有站点的 DNS。
- MIT 许可适用于本项目代码。外部服务、平台商标及第三方素材仍受各自条款约束。公开演示截图请使用离线模式。未经许可，请勿分发从社交平台抓取的用户数据。

## 按粉丝数检索

- TikTok 和 YouTube 通过 Leewou `/creators/search` 发送 `filters.creator.followers.min/max`、`filters.content.keywords`、`platform` 和 `page_size`。按返回人数估价，单次请求最多 10 人。
- 抖音 `/douyin/creator_search` 和小红书 `/xiaohongshu/search_users` 通过 EveryInfra 发送 `keyword` 和 `follower_range`。每个区间都要独立请求。抖音搜索和作品接口的 `limit` 固定为 20，必须核实每组 20 条的计价说明。
- 查询作品与搜索作者分别执行。付款确认绑定平台、检索词、区间、数量、计价单位和最新报价，计量价格使用请求范围估算。展示费用以 Monid 返回的 `cost` 为准。
- 参考 [Leewou API](https://leewou.com/developers/api)、[抖音账号检索](https://everyinfra.com/en/douyin-api/creator_search)、[小红书账号检索](https://everyinfra.com/en/xiaohongshu-api/search_users)。`tests/fixtures/creator-search.json` 仅保存公开参数和测试用报价，运行时重新查价。
