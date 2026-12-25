<p align="center">
  <img src="public/favicon.svg" alt="VPS Catch" width="84" height="84">
</p>

<h1 align="center">VPS Catch · VPS 捡漏</h1>

<p align="center">
  自己搭一个 VPS 比价站，追踪降价、补货和续费成本。<br>
  A self-hosted VPS price and stock tracker built with Cloudflare Workers and D1.
</p>

<p align="center">
  <a href="https://vps-catch-demo.pet-img-lab.workers.dev/"><strong>在线体验</strong></a> ·
  <a href="https://vps-catch-demo.pet-img-lab.workers.dev/deals/demo-la">查看价格走势</a> ·
  <a href="https://github.com/dingxiaopi/vps-catch/releases">版本发布</a> ·
  <a href="LICENSE">MIT</a> ·
  <a href="README.en.md">English</a>
</p>

![VPS Catch 卡片视图，使用虚构的商家和报价](docs/preview.png)

- **看长相**　每台机器按真实配置画出来：机身几层看内存，底座盘位看硬盘，顶上格子看核心，颜色看大区，缺货只剩线框。扫一眼就知道谁大谁小。
- **五个入口**　按“想做什么”分组：找 VPS、帮我选、看行情、值不值、新手入门，组里的页面在页头下面切换。分组写在 `src/views/layout.tsx` 的 `SECTIONS`。
- **按配置选**　拖动滑块调内存、核心、硬盘和流量，当场看到收录报价里的最低价，以及每一项加一级要多花多少、退一级能省多少。
- **选机器**　按地区、线路和硬件筛选，最多并排比较 4 档。搜索框能听懂「日本 2G $20/年」「香港 1T流量 100元以内」这样的说法。
- **看得懂**　「参数和名词」讲清每个参数的意思、每一档够做什么、八种常见用途要多大配置，价格跟着收录的报价变，每台机器的详情页也写明够做什么，另有四十多个名词解释。「数据从哪来」公开每家商家的报价数和上次核验时间。
- **看行情**　「价格分布」把全站报价画成一张图，黄线标出每档内存最低要花多少钱。拿不定主意，去「帮我选」按用途和预算挑三台，或者玩一把抓娃娃机。想在几个地区各放一台，「多地各买一台」算出分散在不同商家的最低总价。
- **查值不值**　把促销文整篇贴进「值不值」，在首页搜索框里直接贴也行，自动认出每一档，和同地区、同等配置的在售套餐比，告诉你偏低还是偏高。原文留在浏览器里。
- **等好价**　查看同一档位的价格历史，设定心理价位，下次来时有货或降价，页头会提示，也可以用 RSS 订阅，也可以订阅全站降价补货 `/changes.rss`。
- **发给朋友**　详情页、对比单和“我的 VPS”都能一键存成图片，在浏览器里画，不上传。
- **算续费**　买完在详情页点一下就记进「我的 VPS」，到期前一周在页头提醒。每台机器在院子里占一格，顶上蹲一只小鸡，快到期的会举牌子。还能比较续费与换机的年成本。收藏和关注保存在浏览器里，换设备时复制一条链接就能带走，不经过服务器。
- **问 AI**　把 `/mcp` 接到支持 MCP 的 AI 助手，直接问「日本 2G 一年 300 以内有什么」。
- **自己运营**　用后台维护套餐，也可按需启用商家采集、论坛线索和数据健康检查。

## 快速体验

[在线演示](https://vps-catch-demo.pet-img-lab.workers.dev/) 无需登录。报价、历史和库存均为虚构数据。演示站关闭了后台、数据导入和购买跳转，每 12 小时更新一次示例日期。

准备 Git、Node.js 24 或更高版本和 npm。已有源码可以跳过前两步。

```sh
git clone https://github.com/dingxiaopi/vps-catch.git
cd vps-catch
npm ci
npm run demo
```

打开 [演示首页](http://localhost:8788/?view=cards)，点进「洛杉矶 · 轻量建站」查看 7 天价格走势。演示使用 4 家虚构商家和 6 款套餐，无需配置密钥或采集商家。每次启动会重建示例套餐，数据单独放在 `.wrangler/demo/`。

## 本地运行

要录入自己的数据，请使用常规开发库。首次运行先执行 `npm ci`，已有依赖可跳过。

```sh
cp -n .dev.vars.example .dev.vars
# 先编辑 .dev.vars，为 ADMIN_PASSWORD 和 IMPORT_TOKEN 分别填写不同的随机值
npm run db:local
npm run dev
```

按终端提示打开首页，到 [本地后台](http://localhost:8787/admin) 添加商家和套餐，或按下文配置[自动抓取](#自动抓取)。新库默认没有商品。本地规则提取可以直接使用，AI 补全依赖 Workers AI。

请勿提交 `.dev.vars`、数据库、通知密钥或采集缓存。仓库不包含第三方商家图标，未配置时使用名称缩写。

## 部署

```sh
npx wrangler login
npx wrangler d1 create vps-deals        # 把输出的 database_id 加进 wrangler.jsonc 的 d1_databases
npm run db:remote                       # 线上建表
npm run deploy
npx wrangler secret put ADMIN_PASSWORD  # 设置后台密码；没设置之前后台打不开
npx wrangler secret put IMPORT_TOKEN    # 自动抓取导入用的密钥
```

然后在 Cloudflare 控制台给这个 Worker 绑定自己的域名（`workers.dev` 在国内基本打不开）。
加了 `database_id` 后本地会换一个新库，需要重新运行 `npm run db:local`。
正式域名启用 HTTPS 后，可在正式环境的 `vars` 设置 `"FORCE_HTTPS": "1"`，让 Worker 在处理页面和接口前将 HTTP 请求重定向到 HTTPS。本地开发无需开启。

### 单独部署演示站

如需复现在线演示，请在全新克隆的项目中运行 `npm ci` 并登录 Wrangler。使用独立的 D1 数据库，避免与正式站共用。以下步骤只适用于演示环境，部署正式站请使用上方的配置。

```sh
cp -n wrangler.demo.example.jsonc wrangler.demo.jsonc
npx wrangler d1 create vps-catch-demo --config wrangler.demo.jsonc --no-update-config
# 把新建库的 database_id 填入 wrangler.demo.jsonc
npx wrangler d1 migrations apply DB --config wrangler.demo.jsonc --remote
npx wrangler d1 execute DB --config wrangler.demo.jsonc --remote --file scripts/demo.sql
npx wrangler deploy --config wrangler.demo.jsonc
```

保持 `DEMO_MODE` 为 `"1"`。定时任务仅平移示例日期，不执行商家核验、论坛采集或 AI 任务。无需配置后台密码、导入密钥或采集工作流。

## 自动抓取

```sh
npm run crawl                                        # 导入本地网站 http://localhost:8787
IMPORT_URL=http://localhost:端口 npm run crawl       # 本地网站用了别的端口时
npm run crawl -- --dry-run                           # 只抓取，不导入
npm run crawl -- --only=bage,orangevps               # 只抓这几家
npm run profiles                                     # 只更新商家的退款、付款等资料
```

- 需要 Node.js 24 以上。第一次运行会把采集程序下载到 `.collector/`。
- 抓哪些商家：`collector/sources.json`，编号来自 resnode-radar 的 `sources.json`。`official-` 开头的由 `collector/clouds.ts` 直接读官网：Vultr、Linode 用不需要登录的官方接口，InterServer、DigitalOcean、RamNode、AWS Lightsail、Hetzner 读价格页。只收内存 64 GB 以内的通用机型，地区只写每一档都能开、又不另外加价的机房。
- 加商家：
  1. 看官网的 `robots.txt` 是否允许抓取，再把编号加进名单。
  2. 用 `--dry-run` 试抓，和官网逐档核对价格。
  3. 官网只写“$”或“¥”时，在 `collector/vendors.ts` 里写明是哪种货币。没登记的会跳过，不会猜。
     同一文件还可以给官网的分类页起中文名，把一个分类的套餐归成一款；写法特殊的商家用 `fix` 先整理，返回 `null` 就不收。
  4. 正式导入。
- 没有加的来源：
  - 要伪造设备标识、解密接口、走代理、改用特殊连接方式或绕过验证：奶爸（Neburst）、PanstarCloud、DMIT、Skyline Connect、AaITR、JCloudHosting、DataOnline、LegendVPS、DataWave、Residential-Service、VmShell
  - `robots.txt` 不允许：RivenCloud、VPSTaxi、JDIDC、Miraigrid、BlossomHost、学长网络
  - 官网拒绝程序访问或弹出验证：NovixLink、WePC（车库云）、DigitalFyre、Misaka、绿云、Flawless Node、懒猫云、ShanDun、MoonVM、PoloCloud、Gomami、Bocchi、HostBlazer、YUNYOO（云悠）、PittQiao、PPFlight、CloudSilk（白丝云）、RFCHOST、TapHip、Zouter
  - 价格在官网上核对不到：HostDare、SaltyFish（咸鱼云）、GoldCloud、ZgoCloud、Tokyonline
  - 官网没有公开的套餐，或要登录才能看：Taipei101、ISIF、IPRaft、Geelinx、NoBrand、Langya、NexKr、WireCat、Peekabo、LightLayer、WLX、VMVM、Nube、GatewaySentry、JTTI
  - 配置写得太少：BestVM（多数只写了内存）、YinNet（只写了 CPU）、Terabix、Mondoze、RadoNet、VMISS（公开接口里没有价格）、ZLIDC
  - 页面标的不是当月付的价：Contabo（24 个月合约的折算价）、OVH（只写“From”）
  - 付款周期、币种或价格对不上：netcup、BeroHost、Goodly Cloud、AetherCloud、TOTHOST、SixtyNet、ResidentialVPS、FacHost、筋斗云（新台币）、CoffeeHost（新台币）
  - 2026-12-25 试抓时没有一档有货：KazeCloud、SynexVM、wawo。qqpw 每次都读不完，DPNET 连不上，VMRack 没读到能用的套餐，USVPS24 只对受邀用户开放，IPMELA 卖的是远程桌面
- 密钥：`.dev.vars` 里的 `IMPORT_TOKEN`。线上用 `npx wrangler secret put IMPORT_TOKEN` 设置同样的值。
- 新套餐直接发布。已有的只更新价格、配置和库存；后台改过的标题、说明、标签、上下架状态会保留。
- 首次购买另收一次的设置费，在 `collector/vendors.ts` 里按分类页登记（`setup`），会显示在价格旁边，并算进两年总价、对比和换机计算。折合价和预算筛选不含设置费。
- 续费价只收官网写明的。RackNerd 年付特价页由 `collector/racknerd.ts` 读取，每次都重新确认“同价续费”的承诺还在，承诺没了就撤掉。其他逐款核对过的写在 `collector/vendors.ts` 的 `SAME_RENEWAL`，价格一变就不再套用，需要重新核对。条款里笼统的“按当时价格续费”不算。
- 官网写明了线路、但采集程序没读到的，在 `collector/vendors.ts` 的 `KNOWN_ROUTES` 里补。只说“优化”“直连”的不填。
- 官网没再看到的套餐，第一次标“库存待核验”，隔 10 分钟以上再次完整抓取仍没看到才标缺货。来源没读全，或数量突然少了一半以上，不做这个判断。这样推断出来的缺货，再次看到时不算补货。
- 价格一下子跌到三成以下或涨到三倍以上，先保留旧价并显示“价格待确认”，下次抓到同样的价格才采用。
- 商品名只差横线、空格或大小写时，沿用原来那一档，不会存成两份。
- 每家最多抓 5 分钟（`collector/crawl.mjs` 的 `BUDGET_MS`）。原来的 150 秒读不全 BageVM 和 OrangeVPS。
- 每家的成败、耗时和档数会报给 `/api/crawls`，在后台“数据健康”查看，保留 90 天。
- 整家都连不上时自动重试一次，还不行就保留上次的数据。
- 搬瓦工的年付价会单独存成一种付法，前台和月付合成一档，默认显示更划算的。
- 常见英文标题会转成中文，词表在 `collector/convert.ts` 的 `WORDS`，只影响新套餐的标题。
- “有货”表示官网给出了库存数，或提供下单入口。官网两样都没有的标“官网未标库存”，排在有货的后面，不参与最低价。
- 价格变化和补货会记下来，前台“降价补货”页显示近 30 天，记录保留 180 天。第一次导入的套餐没有历史，从第二次抓取开始比较。
- 点击统计只记真人点的跳转（浏览器带 `Sec-Fetch-User`），爬虫不算。
- 返佣：后台“商家”里填返佣模板，这家商家所有自动抓取的套餐都会用它跳转。

采集程序是开源项目 [resnode-radar](https://github.com/Mr-HRJ/resnode-radar)（MIT，© 2026 lifcc），固定在 `collector/crawl.mjs` 里写明的版本，我们只改了访问标识。

## 日常流程

1. 后台“待审核”：看采集到的帖子，有用的点“转为草稿”。
2. 编辑草稿：改成中文标题，填商家链接，对着官网核对每一档。没有商家链接不能发布。
   按钮跳转的优先级：这一档的购买链接 → 返佣链接 → 官网购买链接。
3. 勾选“我刚在官网核对过”，发布。
4. 能自动核验的，填“自动核验网址”和页面上应出现的价格，例如 `$39.99`。

自动核验只有在页面上看到这段文字才算成功。被商家拦截或价格变了，会保留原状态并在后台显示原因。
超过 7 天没核验的套餐，前台标“可能已过期”。

## 定时任务（`wrangler.jsonc` 的 `crons`）

| 频率 | 任务 |
|---|---|
| 每小时 | 采集 LowEndTalk、LowEndBox，AI 补全配置；后台填了核验网址的，核验 15 档最久没查的 |
| 每天 11:15（北京时间） | 更新汇率，下架过期优惠，记录当天的捡漏线 |

## 搜索引擎收录

- 每个地区、每条线路都有独立页面，例如 `/vps/hongkong`、`/vps/cn2gia`。没有套餐的不会生成。
- `/sitemap.xml` 自动列出全部页面。绑定域名后，把它提交到 Google Search Console 和 Bing Webmaster。
- 带筛选条件的网址不让收录，避免重复内容。

## 访问统计

默认不统计。要用免费的 Cloudflare Web Analytics：在 Cloudflare 控制台的 Web Analytics 里添加站点，选手动安装，把代码里的 `token` 填到 `wrangler.jsonc` 的 `vars.ANALYTICS_TOKEN`，再部署。这个令牌会出现在网页里，不是密钥。后台和演示站不统计。

如果 Cloudflare 控制台里已经开了自动注入，把 `ANALYTICS_TOKEN` 填成 `auto`：只放行它插入的脚本，不再插第二份，避免重复计数。

## Cloudflare 用量

按 Workers 付费版（每月 5 美元）配置。

- 全部在售套餐打包存在 `snapshot` 表的一行里，页面读这一行，不再把几张表连起来查。抓取、后台保存、更新汇率后会自动重新打包。
- 数据在内存里留一份，每分钟读 1 行确认有没有变化。直接用 SQL 改过数据库的，要再执行 `UPDATE snapshot SET version = version + 1`，否则当天看不到变化。
- 改了 `Deal` 或 `Plan` 的字段，把 `src/db.ts` 里的 `FORMAT` 加一。
- 前台页面缓存 5 分钟，后台改动最多约 6 分钟后在前台看到，本地没有缓存。推广参数（utm、fbclid 等）不会让同一页重复缓存。
- `wrangler.jsonc` 里把单次 CPU 限制在 5 秒，避免出错时产生费用。换回免费版要删掉 `limits`。
- 不要开 Workers Cache（`cache.enabled`）：开了以后，原本免费的图片和样式也按请求计费。
- 数据库读不到时，内存里有旧数据的先继续显示，页面上会注明时间。

## 改哪里

- 站名、AI 模型：`wrangler.jsonc` 的 `vars`
- 论坛来源：`src/jobs.ts` 的 `FEEDS`
- 地区、线路、货币选项：`src/lib/dict.ts`
- 线路说明：`src/lib/dict.ts` 的 `ROUTE_NOTES`
- 颜色和字体：前台在 `public/market.css` 开头的变量，后台在 `public/style.css`。拉丁字符和数字用 Geist（OFL 协议，`public/fonts/`），中文用系统字体
- 商家图标：80×80 的 PNG 放到 `public/logos/<商家编号>.png`，重新启动开发服务或执行 `npm run deploy` 时自动生成索引。请只添加有权使用的图标。

检查：`npm run check`，`npm test`，`npm run smoke`（启动演示站，把站内每一页打开一遍）

## 选购工具与报价历史

已有项目升级时先运行 `npm run db:local`。上线前也要把 0005 至 0012 迁移应用到对应 D1。前台使用现有 Hono 服务端渲染，交互脚本和前台样式分别在 `public/market.js` 和 `public/market.css`。

- 首页按折合年价或月价比较，原币价格和实际付款周期始终保留。搜索会把地区、线路、核心、内存、硬盘、流量、带宽、付款周期和预算提取成筛选条件，其余文字当关键词。金额没写币种按人民币、没写周期按每年算，外币按当前汇率折算。识别结果显示成可以去掉的标签，规则在 `src/lib/search.ts`。多条件在同一档位上判断。价格区间只取上限。下单时才选机房的套餐没有地区，按地区筛选时会在结果上方另外提示，不替商家猜。
- 对比单最多 4 档，跨页保存，可复制链接。接收方看到最新收录的价格，分享链接不会覆盖其已有对比单。下架或不存在的档位会提示。
- 报价以北京时间每天第一条核验为基准，日内变价、库存变化会另记。仅对比同规格、同付款周期、同币种的记录。详情页显示近 180 天内最近 10 条记录和可用的统计。30 天和 90 天均价按有货日计算，每天取最后一条有货记录。不用汇率变化制造降价事件。
- 商家给出库存数时展示上次观测的余量。仅给出下单入口时显示“可下单”。库存和价格由程序读取，付款前仍需核对。
- 后台可以按档位录入同币种同周期的固定续费金额、公开条款链接和核验日期。价格或规格变化会清空原续费证据，需重新核实。对比单的两年金额按实际扣款次数相加，多年付按必须预付的全额计入。
- `/rank` 按公开条件列出在售低价前十，也可以按每 G 内存、每 100G 硬盘、每 T 流量的单价排，不代表网络性能。 `/tools` 用 `public/offers.js` 在浏览器里识别促销文，一次最多 24 档，原文不发给服务器，只把认出的配置和价格交给 `/api/worth`，与同地区、配置不低于它的有货套餐按折合年价比较，付款周期不限。可比的不足 4 款时不下结论，规则在 `src/lib/valuation.ts`。
- `/remaining` 按剩余天数折算一台 VPS 的剩余价值，再和转让价比，看是溢价还是折价。一个周期的天数从到期日往回推一期来数，外币按站点汇率折成人民币，结果每天会变。可以整段粘贴转让帖，在浏览器里认出续费价、到期日和人民币转让价，原文不上传。“我的 VPS”里每台机器也有剩余价值，只在本机算。
- `/nest` 使用站点本地存储，支持 JSON 备份和恢复。机器可按原币种记录，折算用站点汇率。一周内到期或已过期的数量显示在页头，续费后点“已续费”顺延到期日。柱状图列出未来 12 个月每月要付的钱，过期没续的算在本月。机器记录可导出含提前七天提醒的 ICS 日历文件，需导入自己的日历，整窝也可以一次导出未来 12 个月，重复导入会更新原有提醒。更换浏览器、域名或端口不会自动同步，可以用“带到另一台设备”复制一条链接：记录压缩后放在网址 `#` 后面，浏览器不会把这一段发给服务器，拿到链接的人能看到这些记录。
- 保存条件后可在“我的 VPS”复制 RSS 订阅链接。只纳入 24 小时内核验可买的档位，最多 100 条，降价和补货优先。建议缩小条件。订阅地址包含所选筛选项，避免在搜索框中输入隐私信息。localhost 链接仅可从本机访问。

## 持续采集与推送

- 本地启动开发服务后在另一终端运行 `npm run crawl:watch`，即刻执行一次，之后每轮结束间隔六小时。刚抓过时使用 `npm run crawl:watch -- --later`。Ctrl+C 停止，未注册系统启动项。请勿同时启动多个采集进程。
- 线上定时方案在 `.github/workflows/catalog.yml`。需要先有部署站点，在 GitHub 仓库设置变量 IMPORT_URL 为站点 HTTPS 地址，仓库密钥 IMPORT_TOKEN 与 Worker 一致。未设置地址时工作流跳过。此任务独立于 Worker 的每小时核验，后者只处理手动配置 check_url 的档位。
- 站长可选 Telegram 转发。将一个 RSS 链接设为 WATCH_URL，先用 `npm run notify -- --dry-run` 预览。要启用实际投递，配置 WATCH_URL、TELEGRAM_BOT_TOKEN 和 TELEGRAM_CHAT_ID 到通知进程的环境变量，再单独运行 `npm run notify`。首轮仅记录现有条目，此后每十分钟检查一次。进程使用 `.collector/telegram.json` 保存去重状态，一次服务一个订阅和收件会话。浏览器保存条件不会自动发送 Telegram 消息。

### 首页、收藏与数据健康

- 默认显示卡片，可切换成列表或货架。货架只留机器、商家和价格，一屏能摆几十台，悬停看其余信息。三种视图是同一份页面，切换只换样式。视图、年价或月价、深浅色都记在浏览器里，网址里带 `view=list`、`view=wall` 或 `monthly=1` 时以网址为准。
- 按低价排时，每进入一个新价位插一行小标题，按折合人民币分段，不到 24 款时不分。
- “今日值得看”只用近 24 小时的真实变动：降价、补货、官网上新。不够 4 条时补“同档最低”：同地区、同类线路、同内存门槛里至少 4 家可比，并且比第二家低 15% 以上。NAT 和仅 IPv6 的不参与。都没有就不显示。规则在 `src/lib/highlights.ts`。
- 常用条件在 `src/lib/filter.ts` 的 `PRESETS`，没有匹配套餐的会自动隐藏。
- “上新”指商家首次收录满一天之后才出现的套餐，首批导入的不算。
- 星标收藏会记下当时的价格，在“我的 VPS”和现价对比，最多 100 档，随 JSON 备份导出。铃铛是关注，可以设价格上限和 RSS。
- 按 `/` 聚焦搜索框。手机上筛选是底部面板，改条件时预览数量，点按钮才跳转。
- 后台首页的“需要处理”列出超过 13 小时没有抓取、连续两次抓取失败、价格突变待确认、汇率停更和失败的任务，没有问题就不显示。
- 后台“数据健康”（`/admin/health`）列出抓取成功率、每家最近成功时间、连续失败次数、配置齐全率、过期数量，以及待人工核实的套餐。

### 价格分布、帮我选和 AI 接口

- `/map` 一个点是一档在售配置，横轴是内存、硬盘或月流量的档位（`?by=disk`、`?by=traffic`），纵轴是折合年价（对数）。捡漏线是“不低于这一档的最低价”，所以配置更高的反而更便宜时，低档的底价也用它。只算近 7 天核验有货、写明该项的，不含共享 IP 和仅 IPv6。年价超过 ¥5000 的只进表格，不画点。规则在 `src/lib/market.ts`。
- 每天记一次各地区、各内存档的底价（`floors` 表，保留 400 天），满 3 天后在价格分布图下方显示走势。抓取停了一天以上就不记，后台可以手动补记当天。
- 详情页的价格条用同一套规则：同地区、同类线路、内存不低于它的套餐里有几款更便宜，不足 4 款不显示。
- 续费价未知时，详情页写出“续费不超过多少就不用换”：拿配置不低于它的最便宜一款的现价反推，规则在 `src/lib/similar.ts` 的 `breakeven`。对方的续费同样可能会涨，也没算搬迁成本。
- `/catch` 的宽带和预算选项在 `src/lib/picker.ts`，各用途的最低配置取自 `src/lib/learn.ts` 的 `JOBS`，和详情页“够做什么”同一套。预算不够时自动往上加到有货为止，并写明多花多少。三台分别是最省钱、最看重的配置最大、今天付得最少，没有对应的就少给，不凑数。预算内没有对应线路时会放宽并注明。
- `/flock` 在 2 到 4 个地区各选一台，商家互不重复，按内存从小到大给出每一级的最低总价。结果是精确解，不是估算，规则在 `src/lib/flock.ts`。
- 商家页的“价格在同行里算贵吗”只和别家比：同地区、同类线路、内存不低于它，别家不足 4 款的档不算，一组不足 3 档的不显示。
- `/build` 的报价随页面一起下发，拖动时全在浏览器里算，不发请求。来源没写明的项，对那一项有要求时不算。计算和结果排版在 `public/build.js`，服务端首屏用同一份。
- 小机器由 `public/machine.js` 按配置生成，卡片、详情页、鸡窝、娃娃机和存图共用。内存 256 MB 一层，每翻一倍多一层，64 GB 封顶。没写明的部位留空，不猜。颜色在 `public/market.css` 的 `.mc` 一组。鸡窝院子在 `public/nest.js`。
- 抓娃娃机里每台都是符合条件的套餐，抓不抓得到只看爪子和机器正中的距离，没有概率设定。支持鼠标、触屏和键盘，脚本在 `public/play.js`。
- `/mcp` 是给 AI 助手用的只读接口，用官方 [MCP SDK](https://github.com/modelcontextprotocol/typescript-sdk)，有搜索、估价、底价、多地组合、剩余价值、套餐详情和近期变动七个工具，和网页用同一份数据和规则，不需要登录，不写数据库，也不调用 AI 模型。限流用 `wrangler.jsonc` 的 `ratelimits`，同一 IP 每分钟 60 次，没有这一项就不限。每次提问按一次普通请求计费，不经过页面缓存。不想开放就删掉 `src/index.tsx` 里的 `/mcp` 路由和指南页对应的一节。

### 套餐详情页

- 上半部分是当前档位：配置、实付价、折合月价和年价、续费、用两年共付。点档位或付款周期切换，网址带 `?plan=`，可以直接分享。续费价未知时不估算两年费用。
- 价格记录只看当前档位。满 3 天有货记录才画走势，日均价标明有几天记录，缺的日子不补。
- “配置不低，价格更便宜”：已注明的每项配置都不低于当前档位，至少便宜 5%。“差不多的价钱，配置更高”：年价最多高 5%，内存或核心至少多一半。都只在同地区、同类线路里比，对方没写明的配置不算达标。没有符合的就不显示。佣金不参与排序。规则在 `src/lib/similar.ts`，统计在 `src/lib/history.ts`，费用在 `src/lib/cost.ts`。

### 商家档案

- `/providers/<编号>` 的机房、线路、最低价、付款周期和变动记录由在售套餐自动算出。商家列表按名称排序，和佣金无关。
- 成立时间、付款方式、退款、续费和线路测试放在 `collector/profiles.json`，每条必须有官网出处和核对日期。改完运行 `npm run profiles` 写入，`npm run crawl` 结束时也会顺带写入。
- 核对日期更新的才会覆盖已有内容。后台“商家”里也能改，改过的不会被旧资料盖掉，清空的不会自动补回来。
- 官网没写或打不开的不填，页面会列出还缺哪几项。不收录评分、用户评价和稳定性数据。

### 单档关注与换机比较

- 关注和保存的条件最多每 6 小时查一次，一次请求查完，和浏览器里记的上次结果比，有货或便宜 2% 以上才提示，规则在 `public/news.js`。
- 在套餐详情点“关注降价”，可按原币填写每期实付金额上限。订阅绑定商品、档位编号、币种和周期。要接收离站通知，从“我的 VPS”复制 RSS 地址交给阅读器。调整上限后需更新阅读器中的链接，取消本地关注不会撤销已有的公开 RSS 地址。
- 在“我的 VPS”点击“续费还是换机”，会在浏览器中比较近一天核验可买的公开档位。按机器地区、内存和用户输入的最低配置筛选，同款只留成本最低的一档。差额按旧机器年均续费减去新机一年成本、一次性迁移费用和额外重叠租金计算。月付等短周期报价的续费未知时会注明估算，可排除这些报价。已知续费涨价却没有金额时直接跳过。年均成本不等于多年的预付金额。
- 首页可同时筛选最低核心数、内存、硬盘和预算。例子为“日本或者香港 2核 2G内存 20G硬盘 每月30元”。地区用“或”“或者”“、”或“/”连接。规则无法理解的文字会保留为关键词。

## 参与开发

欢迎提交可复现的问题、商家资料纠错或新功能。反馈价格和线路时请附公开来源与核对日期，截图请先遮挡后台信息、订阅地址和密钥。

提交代码前运行 `npm run check`、`npm test` 和 `npm run smoke`，详见 [CONTRIBUTING.md](CONTRIBUTING.md)。安全问题请看 [SECURITY.md](SECURITY.md)。修改数据库时在 `migrations/` 新增顺序编号的迁移，并用 `npm run demo:seed` 验证迁移和演示数据。采集功能依赖独立的 [resnode-radar](https://github.com/Mr-HRJ/resnode-radar)，请遵守各站点的访问规则。

## 许可证

VPS Catch 采用 [MIT 许可证](LICENSE)。第三方依赖和独立采集工具沿用各自的许可证。
