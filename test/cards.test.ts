import { expect, it } from 'vitest';
import { CardSpecs } from '../src/views/parts';

const empty = { cpu: null, ram_mb: null, disk_gb: null, disk_type: null, traffic_gb: null, port_mbps: null };

it('卡片分开标出核心、内存、存储、月流量和带宽，不依赖图形表达数值', () => {
  const plan = { cpu: 0.5, ram_mb: 1536, disk_gb: 1024, disk_type: 'NVMe', traffic_gb: -1, port_mbps: 2500 };
  const html = String(CardSpecs({ plan }));
  for (const id of ['cpu', 'ram', 'disk']) expect(html).toContain('/hardware.svg#' + id);
  for (const value of ['0.5 核', '1.5 GB', '1 TB', 'NVMe 硬盘', '不限流量', '2.5 Gbps']) expect(html).toContain(value);
});

it('未提供的参数保留位置，完全没有配置时提示查看来源', () => {
  const html = String(CardSpecs({ plan: { ...empty, ram_mb: 512, traffic_gb: 500 } }));
  expect(html).toContain('512 MB');
  expect(html).toContain('500 GB');
  expect(html.match(/未注明/g)).toHaveLength(3);
  expect(String(CardSpecs({ plan: empty }))).toContain('来源没有写明配置');
});
