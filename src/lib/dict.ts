export const REGIONS = {
  us_west: '美西', us_central: '美国中部', us_east: '美东', us: '美国', canada: '加拿大',
  hongkong: '香港', japan: '日本', singapore: '新加坡', taiwan: '台湾', korea: '韩国',
  germany: '德国', netherlands: '荷兰', uk: '英国', europe: '欧洲其他', asia: '亚太其他', other: '其他',
} as const;

/** 卡片上的两位地区代码 */
export const REGION_CODES: Record<keyof typeof REGIONS, string> = {
  us_west: 'US', us_central: 'US', us_east: 'US', us: 'US', canada: 'CA', hongkong: 'HK', japan: 'JP', singapore: 'SG', taiwan: 'TW', korea: 'KR',
  germany: 'DE', netherlands: 'NL', uk: 'UK', europe: 'EU', asia: 'AP', other: '··',
};
/** 选“美国”时包含美西、美东和中部 */
export const inRegion = (regions: readonly string[], want: string) => regions.some((r) => r === want || (want === 'us' && r.startsWith('us_')));

export const ROUTES = {
  cn2gia: 'CN2 GIA', as9929: 'AS9929', cmin2: 'CMIN2', as4837: 'AS4837', cmi: '移动 CMI',
  softbank: '软银 / IIJ', isp: '双 ISP / 住宅', bgp: '国际 BGP', nat: 'NAT 共享 IP',
} as const;

/** 线路页上的说明，和选购指南里的说法保持一致 */
export const ROUTE_NOTES: Record<keyof typeof ROUTES, string> = {
  cn2gia: '电信的高端线路（AS4809），晚高峰通常比普通线路稳，价格也更高。电信宽带优先看。',
  as9929: '联通的高端线路，比普通的 AS4837 更稳。联通宽带优先看。',
  cmin2: '移动的高端线路（AS58807）。移动宽带优先看。',
  as4837: '联通的普通线路，价格低，多数时候够用。',
  cmi: '移动的普通国际线路（AS58453）。',
  softbank: '日本运营商的线路，常见于日本机房。',
  isp: '商家标注为双 ISP 或住宅 IP 的套餐。某个平台认不认这个 IP，要以实际测试为准。',
  bgp: '通常没有为国内访问做优化，适合放面向海外的服务。',
  nat: '便宜，但没有独立 IPv4，只能用分配的端口，不适合直接建站。',
};

export const CYCLES = {
  monthly: { label: '月', perYear: 12 },
  quarterly: { label: '季', perYear: 4 },
  semiannual: { label: '半年', perYear: 2 },
  yearly: { label: '年', perYear: 1 },
  biennial: { label: '两年', perYear: 1 / 2 },
  triennial: { label: '三年', perYear: 1 / 3 },
} as const;

export const CURRENCIES = { USD: '$', EUR: '€', GBP: '£', CNY: '¥', HKD: 'HK$', CAD: 'CA$', JPY: 'JP¥' } as const;
export const STOCKS = { in_stock: '有货', out_of_stock: '缺货', unknown: '库存待核验' } as const;
export const RENEWALS = { same: '续费同价', higher: '续费涨价', unknown: '续费待确认' } as const;

/** 商家资料的种类，按展示顺序 */
export const FACTS = { founded: '成立时间', payment: '付款方式', refund: '退款', renewal: '续费和调价', test: '线路测试' } as const;
export type FactKind = keyof typeof FACTS;

export type Region = keyof typeof REGIONS;
export type Route = keyof typeof ROUTES;
export type Cycle = keyof typeof CYCLES;
export type Currency = keyof typeof CURRENCIES;
export type Stock = keyof typeof STOCKS;
export type Renewal = keyof typeof RENEWALS;

export function isKey<T extends object>(dict: T, value: unknown): value is keyof T & string {
  return typeof value === 'string' && Object.hasOwn(dict, value);
}
export const pickKeys = <T extends object>(dict: T, values: unknown[]) =>
  [...new Set(values)].filter((v): v is keyof T & string => isKey(dict, v));
