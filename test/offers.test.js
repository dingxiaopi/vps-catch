import { describe, expect, it } from 'vitest';
import { parseOffers } from '../public/offers.js';

const short = (t) => parseOffers(t).map((o) => [o.region, o.cpu, o.ram, o.price, o.currency, o.cycle].join(' '));
describe('认出促销文里的报价', () => {
  it.each([
    ['日本 2核 2G 内存 $39.99/年', ['japan 2 2 39.99 USD yearly']],
    ['香港 1C1G 20G SSD 1T流量 100M带宽 月付30元', ['hongkong 1 1 30 CNY monthly']],
    ['洛杉矶 CN2 GIA 2核/4GB/40G NVMe/2TB/月 1Gbps 年付 ¥399', ['us_west 2 4 399 CNY yearly']],
    ['512MB RAM, 1 vCPU, 10GB SSD, 1TB bandwidth @ 1Gbps - €9.99 per year, Amsterdam', ['netherlands 1 0.5 9.99 EUR yearly']],
    ['硬盘 20G 内存 1G 每月 15 元', [' 1 15 CNY monthly'].map((x) => ' ' + x)],
    ['新加坡 4G 内存 半年付 120 元', ['singapore  4 120 CNY semiannual']],
    ['Tokyo KVM 2 vCPU 4 GB DDR4 RAM $5.50/mo or $55/year', ['japan 2 4 5.5 USD monthly', 'japan 2 4 55 USD yearly']],
    ['HK$88/月 香港 2G', ['hongkong  2 88 HKD monthly']],
  ])('%s', (text, want) => expect(short(text)).toEqual(want));

  it('一行一档的表格', () => {
    expect(short(`黑五特价 洛杉矶机房
套餐A | 1核 | 1G | 20G SSD | 1T流量 | $10.88/年
套餐B | 2核 | 2G | 40G SSD | 2T流量 | $17.88/年
套餐C | 4核 | 4G | 80G SSD | 4T流量 | $35.88/年`)).toEqual(['us_west 1 1 10.88 USD yearly', 'us_west 2 2 17.88 USD yearly', 'us_west 4 4 35.88 USD yearly']);
  });
  it('配置分行写，价格在最后', () => {
    expect(short(`KVM-1
1x vCPU
1GB RAM
20GB NVMe
2TB Bandwidth
1Gbps Port
$2.99/month
Order: https://example.com/?pid=1

KVM-2
2x vCPU
4GB RAM
40GB NVMe
4TB Bandwidth
$24/quarter
Location: Frankfurt, Germany`)).toEqual(['germany 1 1 2.99 USD monthly', 'germany 2 4 24 USD quarterly']);
  });
  it('价格写在前面', () => {
    expect(short(`Starter - $12/yr
- 1 Core
- 768MB RAM
- 15GB SSD
Plus - $20/yr
- 2 Cores
- 2GB RAM
- 30GB SSD`)).toEqual([' 1 0.75 12 USD yearly', ' 2 2 20 USD yearly']);
  });
  it('多个机房各归各的，写不清的不填地区', () => {
    expect(short('香港 1核1G 月付 25元\n日本 1核1G 月付 20元').map((x) => x.split(' ')[0])).toEqual(['hongkong', 'japan']);
    expect(short('香港/日本/新加坡可选 1核1G 月付 25元')[0]).toBe(' 1 1 25 CNY monthly');
  });
  it('赠金、立减和原价不算报价', () => {
    expect(short('充值送 $100，2核2G 年付 $30，立减 $5')).toEqual([' 2 2 30 USD yearly']);
  });
  it('缺内存或周期时注明，不乱填', () => {
    expect(parseOffers('特价 $9.9')[0].missing).toEqual(['内存', '付款周期']);
    expect(parseOffers('今天天气不错')).toEqual([]);
    expect(parseOffers('')).toEqual([]);
  });
  it('很长的乱文本也很快返回', () => {
    const t = performance.now();
    parseOffers('1G2G 3T $ 年 月 '.repeat(3000));
    parseOffers('9'.repeat(20000));
    parseOffers('\n$1/mo 1G'.repeat(3000));
    expect(performance.now() - t).toBeLessThan(1500);
  });
});
