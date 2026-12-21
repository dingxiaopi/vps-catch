// 本机使用的报价比较。首周期按实付，后续按已核实续费金额或当前报价估算。
export function compareRenewal(machine, offers, { fee, overlap, target, ram, cpu, disk, verified }) {
  const cents = (value) => Math.round(value * 100);
  const baseline = cents((machine.cost * 12) / machine.months);
  const candidates = new Map();
  for (const offer of offers) {
    if (machine.region && !offer.regions.includes(machine.region)) continue;
    if ((offer.ram ?? 0) < ram || (offer.cpu ?? 0) < cpu || (offer.disk ?? 0) < disk) continue;
    const cycles = 12 / offer.months;
    const estimated = cycles > 1 && offer.renewal == null;
    if (estimated && (verified || offer.increase)) continue;
    const runRate = cycles > 1 ? offer.first + (cycles - 1) * (offer.renewal ?? offer.first) : offer.first * cycles;
    const duplicate = cents((runRate * overlap) / 365);
    const cost = cents(runRate) + duplicate + cents(fee);
    const saving = baseline - cost;
    if (saving <= 0 || saving < cents(target)) continue;
    const prior = candidates.get(offer.deal);
    if (!prior || prior.cost > cost || (prior.cost === cost && prior.estimated && !estimated)) {
      candidates.set(offer.deal, { ...offer, estimated, saving, cost, duplicate, runRate: cents(runRate) });
    }
  }
  return { baseline, rows: [...candidates.values()].sort((a, b) => a.cost - b.cost || a.first - b.first) };
}
