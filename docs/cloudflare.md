# 爆了么的 Cloudflare 部署

[在线工作台](https://tools.liyue.io/topic) 由 Worker `liyue-tools-topic` 提供。访客自行添加 Monid Key。域名与本地版的浏览器存储彼此独立，本地历史和 Key 不会上传或自动迁移到线上。

## 自行部署前

本文的主机名和 Worker 名称属于维护者的线上实例。部署到自己的账号时，先修改 `wrangler.jsonc` 里的 name 和三个不同的 namespace_id，并把 `cloudflare/worker.ts` 中的 host 改成自己控制的主机名。请确认 Cloudflare 登录的是正确账号。安装包已包含语言菜单，不需要给 Worker 配置翻译服务或 Monid Key。

## 路由与数据

- Cloudflare Custom Domain 绑定整个 `tools.liyue.io`。仅 `/topic`、`/topic/` 及其允许的资源与接口可用，其他应用路径返回 404。域名绑定在 Cloudflare 中单独维护，日常发布脚本不会重写 DNS 或其他 Worker 路由。不要在同一主机名下部署不可信脚本，浏览器按来源共享存储。
- `cloudflare/build.mjs` 在 `.cloudflare/site` 隔离构建 Next.js 页面，保留本机的 `.next`。只有入选的前端文件进入 `.cloudflare/public`。文档、测试、源码映射、环境文件和服务端代码不作为网站文件提供。演示内容带有「离线原型示例」标识。
- `cloudflare/worker.ts` 处理 HTTPS、路由、限流和安全响应头，复用本地 API 的 Monid 参数校验、报价复核和付费确认。请求只访问预设 Monid 主机与接口，拒绝上游重定向。仅目录查询无需 Key。
- Key 存在访客当前标签页会话里。发起请求时经 HTTPS 进入 Cloudflare Worker，在内存中转发给 Monid。Worker 未配置共享 Key、数据库、请求日志或可公开的预览链接。页面与 API 响应要求不缓存。Cloudflare 仍会处理网络请求，站点管理员可以更改将来的代码。
- 接口要求同源，POST 要求 JSON 和自定义 Key 请求头，正文最多 6000 字节。流式请求也会受限。来源校验可以限制浏览器跨站调用，独立客户端仍能自行构造请求，因此依赖用户自己的 Key、上游权限与限流共同保护。

## 安全边界

| 范围 | 规则 |
| --- | --- |
| 所有 API 合计 | 每 IP 每 60 秒 120 次 |
| 连接、查价、读取目录 | 分别每 IP 每 60 秒 20 次 |
| 提交执行 | 每 IP 每 60 秒 60 次 |
| 超限 | 返回 HTTP 429 与 `Retry-After: 60` |
| 浏览器 | HSTS 仅当前主机，禁止嵌套、内容类型嗅探以及摄像头、麦克风、位置和支付权限 |

[Cloudflare 限流绑定](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/) 在边缘位置计数，可能存在短时偏差。上述数值独立于 Monid 的免费额度和实际消费上限。共享出口网络可能共用一个 IP 的站点额度。

CSP 限制脚本来源和内联脚本哈希，封面只允许预设平台的 HTTPS 图片域名。首页使用 `no-transform` 保持交付内容与构建产物一致，避免向填写 Key 的页面注入统计脚本。Cloudflare 也不会在该页自动插入 [JavaScript Detections](https://developers.cloudflare.com/cloudflare-challenges/challenge-types/javascript-detections/) 脚本。区域已有的防火墙和安全验证策略保持原样，部分网络可能看到 Cloudflare 验证页。

## 更新与检查

在项目根目录使用 Node.js 24 和 Wrangler 4。首次使用需安装依赖，并使用有权维护该 Worker 的 Cloudflare 账号登录。不要把 Monid Key 写进环境文件、构建命令或 Worker 绑定。

~~~sh
npm ci
npm install -g wrangler@4.168.0
wrangler login
wrangler whoami
npm run typecheck
npm test
npm run preview:cf
~~~

预览地址为 [本机 /topic](http://127.0.0.1:8787/topic)。确认后停止预览，运行 `npm run deploy:cf`。命令会重新构建并上传新版本。若输出显示没有新部署的触发器，请核对控制台中已有的自定义域名绑定。重新建站时在 Worker 的 Settings → Domains & Routes 中添加 [自定义域名](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/)，先确认没有 DNS 或路由冲突。

正常打开工作台并检查浏览器控制台，确认页面资源位于 `/topic/` 下。用量面板中的目录来自公开接口，不产生 Monid 费用。以下可选测试需要 Python、Playwright 和 Chrome，会在新的浏览器上下文中拦截所有 Monid 请求。

~~~powershell
$env:BENCH_URL = 'https://tools.liyue.io/topic'
python tests/ui_smoke.py
~~~

回滚时进入 Cloudflare Dashboard → Workers & Pages → liyue-tools-topic → Deployments，选取已验收的版本并执行 Rollback。回滚后重新核对首页、脚本策略、目录和接口防护。若用户的 Key 泄露，在 Monid 控制台撤销并重新创建，再在工作台里更换。清除浏览器中的 Key 不会撤销 Monid 授权。
