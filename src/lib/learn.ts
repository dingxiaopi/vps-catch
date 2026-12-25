/** 名词页的内容。数字能算的都在这里算，不凭印象写 */
export type Tier = [at: number, text: string];
/** 每一档大概够做什么，at 对应 market.ts 里 METRICS 的分档 */
export const LADDERS: { key: 'ram' | 'disk' | 'traffic'; title: string; what: string; tip: string; tiers: Tier[] }[] = [
  { key: 'ram', title: '内存', what: '同时能开多少程序。不够用时程序会变慢，甚至被系统强行关掉，所以最先看它。',
    tip: '数据库、Docker、Java 程序都吃内存。拿不准就往上选一档，内存比核心更容易先用完。',
    tiers: [[512, '一两个小脚本、探针。系统自己就要占掉一部分'], [1024, '个人博客、静态网站、小机器人'], [2048, '网站加数据库，或者几个 Docker 容器'], [4096, '七八个自建服务，几个人玩的 Minecraft'], [8192, '小团队的业务、带模组的游戏服'], [16384, '几个网站合在一台，或较大的数据库']] },
  { key: 'disk', title: '硬盘', what: '系统、程序和文件都放在这里。Linux 系统本身通常占几个 GB。',
    tip: '同样大小，NVMe 最快，SSD 其次，HDD 最慢但便宜。数据库选 NVMe，放备份选 HDD 就行。',
    tiers: [[10, '只装系统和一两个小程序'], [20, '一个网站，图片不多'], [40, '几个网站，或者一组 Docker 镜像'], [80, '带图片的网站、常用的自建服务'], [160, '相册、代码仓库、日志'], [500, '网盘、异地备份'], [1000, '大量照片和视频']] },
  { key: 'traffic', title: '月流量', what: '一个月总共能传多少数据，用完会限速、停机或加收费用，每家不同。',
    tip: '看清是单向还是双向：双向计费时，上传和下载都算，中转类用途要乘以 2。“不限流量”通常也有合理使用条款。',
    tiers: [[500, '个人博客、脚本，绰绰有余'], [1000, '普通网站，或者每天看几小时视频'], [2000, '图片多的网站'], [5000, '经常下载，或给几个人共用'], [10000, '下载站、大文件分发'], [Infinity, '一直在传数据，自己又懒得盯用量']] },
];

const GB = 8000; // 1 GB = 8000 兆比特
export const fileSeconds = (mbps: number, gb = 1) => (gb * GB) / mbps;
/** 1 TB 流量能做什么 */
export const perTb = { pages: Math.round(1e6 / 2), videoHours: Math.round((1000 * GB) / 5 / 3600), steadyMbps: (1000 * GB) / (30 * 86400) };
export const span = (seconds: number) => (seconds < 60 ? `${Math.round(seconds * 10) / 10} 秒` : seconds < 3600 ? `${Math.round(seconds / 6) / 10} 分钟` : seconds < 172800 ? `${Math.round(seconds / 360) / 10} 小时` : `${Math.round(seconds / 8640) / 10} 天`);

export type Job = { name: string; first: string; need: { ram: number; cpu: number; disk: number; traffic: number }; note: string; /** 要让别人直接访问，共用 IP 的机器不合适 */ open?: boolean };
/** 用途对应的起步配置，单位和“按配置选”的刻度一致 */
export const JOBS: Job[] = [
  { name: '学 Linux、练手', first: '价格', need: { ram: 512, cpu: 1, disk: 10, traffic: 0 }, note: '先买月付，弄坏了重装就行。' },
  { name: '个人博客、作品集', first: '内存', need: { ram: 1024, cpu: 1, disk: 20, traffic: 500 }, note: '静态网站 512 MB 也够，WordPress 建议 1 GB 起。', open: true },
  { name: '脚本、机器人、探针', first: '价格', need: { ram: 512, cpu: 1, disk: 10, traffic: 500 }, note: '几乎不占资源。别用唯一一台机器监控它自己。' },
  { name: 'Docker 自建服务', first: '内存', need: { ram: 2048, cpu: 2, disk: 40, traffic: 1000 }, note: '每多一个服务，大约多留 200 到 500 MB 内存。' },
  { name: '数据库、小型业务', first: '内存和硬盘', need: { ram: 4096, cpu: 2, disk: 80, traffic: 1000 }, note: '选 NVMe，并且在另一家商家放一份备份。' },
  { name: '异地备份、网盘', first: '硬盘', need: { ram: 512, cpu: 1, disk: 500, traffic: 1000 }, note: 'CPU 不重要。线路决定你上传有多快。' },
  { name: '下载、大文件分发', first: '流量和带宽', need: { ram: 1024, cpu: 1, disk: 80, traffic: 10000 }, note: '先问清超量以后是限速还是停机。', open: true },
  { name: 'Minecraft 开服', first: '单核性能和内存', need: { ram: 4096, cpu: 2, disk: 40, traffic: 1000 }, note: '原版几个人玩从 4 GB 起，大型整合包要 8 GB 以上。延迟比带宽重要。' },
];
const NEED = { ram: '内存', cpu: '核心', disk: '硬盘', traffic: '月流量' } as const;
type Specs = { cpu: number | null; ram_mb: number | null; disk_gb: number | null; traffic_gb: number | null };
/**
 * 这一档够做什么。要用到的配置有一项没注明，就不判断那种用途，也不猜。
 * ok 从要求高的排到低的；next 是只差一项、而且差得最少的用途，差四倍以上的不提
 */
export function suits(p: Specs, shared = false): { ok: Job[]; next: { job: Job; key: keyof Job['need'] } | null } | null {
  const have = { ram: p.ram_mb, cpu: p.cpu, disk: p.disk_gb, traffic: p.traffic_gb === -1 ? Infinity : p.traffic_gb };
  if (have.ram == null) return null;
  const heavy = (a: Job, b: Job) => b.need.ram - a.need.ram || b.need.disk - a.need.disk || b.need.traffic - a.need.traffic;
  const judged = JOBS.filter((j) => !(shared && j.open)).flatMap((job) => {
    const keys = (Object.keys(NEED) as (keyof Job['need'])[]).filter((k) => job.need[k] > 0);
    return keys.some((k) => have[k] == null) ? [] : [{ job, lacks: keys.filter((k) => have[k]! < job.need[k]) }];
  }).sort((a, b) => heavy(a.job, b.job));
  if (!judged.length) return null;
  const near = judged.filter((x) => x.lacks.length === 1).map(({ job, lacks: [key] }) => ({ job, key: key!, gap: job.need[key!] / have[key!]! })).filter((x) => x.gap <= 4).sort((a, b) => a.gap - b.gap)[0];
  return { ok: judged.filter((x) => !x.lacks.length).map((x) => x.job), next: near ? { job: near.job, key: near.key } : null };
}
export const needName = (key: keyof Job['need']) => NEED[key];
export const POOR_FIT = [
  ['跑大语言模型', '普通 VPS 没有显卡，内存够也很慢。租 GPU 服务器或直接用 API 更划算。'],
  ['长时间占满 CPU', '挖矿、转码、压测多半违反共享核心的使用条款，会被限速或停机。'],
  ['存唯一的一份数据', '商家可能出故障甚至关门。重要数据至少再留一份在别处。'],
] as const;

export type Term = [name: string, text: string];
export const TERMS: { group: string; id: string; items: Term[] }[] = [
  { group: '机器', id: 'machine', items: [
    ['VPS', '把一台大服务器切成很多份，每份像一台独立的电脑，有自己的系统和管理员权限。'],
    ['VDS', '没有统一标准，多数商家用它表示核心或带宽独享的 VPS，价格更高。以商品说明为准。'],
    ['独立服务器', '整台物理机都归你，也叫独服、杜甫。'],
    ['vCPU', '虚拟核心，通常对应物理 CPU 的一个线程，不等于一整个物理核心。'],
    ['共享核心', '和别人共用 CPU，别人忙的时候你会变慢。便宜的 VPS 基本都是这种。'],
    ['独享核心', '核心只给你用，适合长时间跑满的程序。'],
    ['KVM', '完整的虚拟化，有自己的内核，能装 Docker，也能换系统。现在的主流。'],
    ['OpenVZ、LXC', '和宿主机共用内核，便宜，但换内核、装 Docker 会受限制。'],
    ['超售', '卖出去的总量超过机器实际有的。适度超售很常见，过度了就会卡。'],
    ['NVMe、SSD、HDD', '硬盘类型，从快到慢。NVMe 和 SSD 是闪存，HDD 是机械硬盘。'],
    ['RAID-10', '几块硬盘互相镜像，坏一块不丢数据。它不是备份，误删照样没了。'],
    ['Swap', '拿硬盘当内存用，能救急，但慢很多。'],
    ['快照', '给整台机器存一个可以恢复的状态。改大配置前先存一份。'],
  ] },
  { group: '网络', id: 'network', items: [
    ['带宽、端口', '同一时刻最快能传多快，单位 Mbps 或 Gbps。除以 8 才是每秒多少 MB。'],
    ['共享带宽', '标的是最高速度，和同一台机器上的人一起用，晚上可能达不到。'],
    ['单向、双向流量', '单向通常只算发出去的，双向是收发都算。同样写 1 TB，双向实际少一半左右。'],
    ['IPv4', '最通用的地址，数量有限，所以要钱。要给国内多数人访问，最好有独立 IPv4。'],
    ['IPv6', '新一代地址，几乎不要钱。只有 IPv6 的机器便宜，但你的网络也要支持才连得上。'],
    ['NAT', '很多台机器共用一个 IPv4，只分给你几个端口。便宜，不适合直接建站。'],
    ['原生 IP', 'IP 的注册地和机房所在国家一致。相对的是“广播 IP”，注册在别处，拿到这里用。'],
    ['住宅 IP、双 ISP', '地址登记在家庭宽带运营商名下。标注由商家给出，某个平台认不认要自己试。'],
    ['去程、回程', '你到服务器是去程，服务器到你是回程，两边走的线路可能不同。看网页、下载主要受回程影响。'],
    ['延迟', '数据来回一趟的时间，单位毫秒，主要由距离和绕路决定，加带宽降不下来。'],
    ['丢包', '数据在路上丢了要重传。晚高峰丢包高，再大的带宽也跑不起来。'],
    ['高防', '能挡住一定规模的流量攻击。没有高防时，被攻击后 IP 可能会被商家暂时停用，也叫“黑洞”。'],
  ] },
  { group: '线路', id: 'route', items: [
    ['CN2 GIA', '电信的高端线路，全程走 CN2（AS4809）。电信宽带优先看。'],
    ['CN2 GT', '只有国际段走 CN2，进了国内走普通的 163 网，晚高峰比 GIA 差。只写“CN2”时先问清是哪种。'],
    ['163（AS4134）', '电信的普通线路，用的人最多，晚上容易堵。'],
    ['AS9929', '联通的高端线路，比 AS4837 稳。联通宽带优先看。'],
    ['AS4837', '联通的普通线路，价格低，多数时候够用。'],
    ['CMIN2', '移动的高端线路（AS58807）。移动宽带优先看。'],
    ['CMI', '移动的普通国际线路（AS58453）。'],
    ['国际 BGP', '接了多家国外运营商，访问海外很好，通常没有为国内访问做优化。'],
    ['软银、IIJ', '日本的运营商线路，常见于日本机房。'],
    ['三网优化', '说的是电信、联通、移动都做了优化，但没说具体线路。下单前要测试 IP 或看线路截图。'],
  ] },
  { group: '价格和圈内话', id: 'slang', items: [
    ['续费同价', '第二年还是这个价。没写明的，可能会恢复原价，先问再买。'],
    ['设置费', '只在第一次付款时收。比价时要算进去。'],
    ['年付、月付', '年付通常更便宜，月付随时能走。第一次买的商家，先月付试试。'],
    ['小鸡', 'VPS 的昵称。“我的 VPS”里每台机器顶上都蹲着一只。'],
    ['传家宝', '价格低、配置好，而且续费不涨价的绝版套餐。'],
    ['溢价', '二手转让时，价格高出剩余价值的部分。可以在“值不值”的“二手转让”里算。'],
    ['灵车', '便宜但不靠谱、随时可能出问题的商家或套餐。'],
    ['跑路', '商家突然关门、联系不上。小商家别一次付好几年。'],
    ['吃灰', '买了不用。先想好用途再下单。'],
  ] },
];
