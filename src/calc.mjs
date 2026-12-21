export function roundCents(value) {
  if (!Number.isFinite(value)) return 0;
  const sign = value < 0 ? -1 : 1;
  return (sign * Math.round((Math.abs(value) + Number.EPSILON) * 100)) / 100;
}

export function getActiveFeeItems(platform, options = {}) {
  if (!platform || !platform.fees) {
    throw new Error('Invalid platform definition passed to calculator.');
  }

  const extras = Array.isArray(platform.fees.extras) ? platform.fees.extras : [];

  // Extras marked replacesBase override the standard schedule (e.g. Gumroad Discover 30% flat).
  for (const extra of extras) {
    if (extra.replacesBase && extra.type === 'checkbox' && Boolean(options[extra.id])) {
      return [
        {
          id: extra.id,
          label: extra.label,
          ratePct: Number(extra.ratePct) || 0,
          fixed: Number(extra.fixed) || 0
        }
      ];
    }
  }

  const items = [];

  for (const baseItem of platform.fees.base || []) {
    items.push({
      id: baseItem.id,
      label: baseItem.label,
      ratePct: Number(baseItem.ratePct) || 0,
      fixed: Number(baseItem.fixed) || 0
    });
  }

  if (options.isInternational && platform.fees.intl) {
    items.push({
      id: platform.fees.intl.id,
      label: platform.fees.intl.label,
      ratePct: Number(platform.fees.intl.ratePct) || 0,
      fixed: Number(platform.fees.intl.fixed) || 0
    });
  }

  if (options.hasFx && platform.fees.fx) {
    items.push({
      id: platform.fees.fx.id,
      label: platform.fees.fx.label,
      ratePct: Number(platform.fees.fx.ratePct) || 0,
      fixed: Number(platform.fees.fx.fixed) || 0
    });
  }

  for (const extra of extras) {
    if (extra.replacesBase) continue;

    if (extra.type === 'checkbox' && Boolean(options[extra.id])) {
      items.push({
        id: extra.id,
        label: extra.label,
        ratePct: Number(extra.ratePct) || 0,
        fixed: Number(extra.fixed) || 0
      });
    } else if (extra.type === 'select' && Array.isArray(extra.options)) {
      const selectedVal = String(options[extra.id] ?? 'none');
      const matched = extra.options.find((opt) => String(opt.value) === selectedVal);
      if (matched && (Number(matched.ratePct) > 0 || Number(matched.fixed) > 0)) {
        items.push({
          id: `${extra.id}_${matched.value}`,
          label: matched.label,
          ratePct: Number(matched.ratePct) || 0,
          fixed: Number(matched.fixed) || 0
        });
      }
    }
  }

  return items;
}

export function calculateTakeHome(platform, options = {}) {
  const rawGross = Number(options.gross ?? options.amount ?? 0);
  const gross = roundCents(rawGross > 0 ? rawGross : 0);
  const monthlySales = Math.max(1, Math.round(Number(options.monthlySales ?? options.volume ?? 1) || 1));

  if (gross <= 0) {
    return {
      gross: 0,
      totalFees: 0,
      effectiveRatePct: 0,
      netAmount: 0,
      breakdown: [],
      monthlyNet: 0,
      annualFees: 0
    };
  }

  const activeItems = getActiveFeeItems(platform, options);
  const breakdown = activeItems.map((item) => {
    const amount = roundCents(gross * (item.ratePct / 100) + item.fixed);
    return {
      id: item.id,
      label: item.label,
      ratePct: item.ratePct,
      fixed: item.fixed,
      amount
    };
  });

  const totalFees = roundCents(breakdown.reduce((sum, item) => sum + item.amount, 0));
  const netAmount = roundCents(gross - totalFees);
  const effectiveRatePct = roundCents((totalFees / gross) * 100);
  const monthlyNet = roundCents(netAmount * monthlySales);
  const annualFees = roundCents(totalFees * monthlySales * 12);

  return {
    gross,
    totalFees,
    effectiveRatePct,
    netAmount,
    breakdown,
    monthlyNet,
    annualFees
  };
}

export function calculateReversePrice(platform, targetNet, options = {}) {
  const target = roundCents(Number(targetNet) > 0 ? Number(targetNet) : 0);
  const monthlySales = Math.max(1, Math.round(Number(options.monthlySales ?? options.volume ?? 1) || 1));

  if (target <= 0) {
    return {
      requiredGross: 0,
      totalFees: 0,
      effectiveRatePct: 0,
      actualNet: 0,
      breakdown: [],
      monthlyNet: 0,
      annualFees: 0
    };
  }

  const activeItems = getActiveFeeItems(platform, options);
  const totalRate = activeItems.reduce((sum, item) => sum + item.ratePct / 100, 0);
  const totalFixed = activeItems.reduce((sum, item) => sum + item.fixed, 0);

  if (totalRate >= 1) {
    throw new Error(`Combined percentage rate (${totalRate * 100}%) cannot be >= 100%.`);
  }

  // Search a narrow cent window around the algebraic solution to absorb per-line rounding.
  const approxGross = roundCents((target + totalFixed) / (1 - totalRate));
  const startCents = Math.max(1, Math.round(approxGross * 100) - 10);
  const endCents = Math.round(approxGross * 100) + 10;

  let bestExactOrAbove = null;
  let bestClosest = null;
  let minDiff = Infinity;

  for (let cents = startCents; cents <= endCents; cents += 1) {
    const candidateGross = cents / 100;
    const res = calculateTakeHome(platform, { ...options, gross: candidateGross, monthlySales });
    const diff = Math.abs(res.netAmount - target);

    if (res.netAmount >= target && (!bestExactOrAbove || res.netAmount < bestExactOrAbove.netAmount)) {
      bestExactOrAbove = res;
    }

    if (diff < minDiff || (diff === minDiff && res.netAmount >= target)) {
      minDiff = diff;
      bestClosest = res;
    }
  }

  const chosen =
    bestExactOrAbove && bestExactOrAbove.netAmount - target <= 0.02
      ? bestExactOrAbove
      : bestClosest;

  return {
    requiredGross: chosen.gross,
    totalFees: chosen.totalFees,
    effectiveRatePct: chosen.effectiveRatePct,
    actualNet: chosen.netAmount,
    breakdown: chosen.breakdown,
    monthlyNet: chosen.monthlyNet,
    annualFees: chosen.annualFees
  };
}

export function comparePlatforms(platforms, options = {}, mode = 'takehome') {
  const rows = platforms.map((platform) => {
    const result =
      mode === 'reverse'
        ? calculateReversePrice(platform, options.targetNet ?? options.gross ?? 0, options)
        : calculateTakeHome(platform, options);
    return { platform, result };
  });

  rows.sort((a, b) => {
    if (mode === 'reverse') {
      return a.result.requiredGross - b.result.requiredGross;
    }
    return b.result.netAmount - a.result.netAmount;
  });

  return rows;
}

export function formatUSD(value) {
  const num = Number(value) || 0;
  const sign = num < 0 ? '-' : '';
  return `${sign}$${Math.abs(num).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })}`;
}

export function formatPct(value) {
  return `${(Number(value) || 0).toFixed(2)}%`;
}

export const formatPercent = formatPct;

function formatFeeLineStep(item, gross) {
  const parts = [];
  if (item.ratePct > 0) parts.push(`${formatUSD(gross)} × ${item.ratePct}%`);
  if (item.fixed > 0) {
    parts.push(item.ratePct > 0 ? formatUSD(item.fixed) : `${formatUSD(item.fixed)} flat`);
  }
  const expr = parts.length ? parts.join(' + ') : '$0.00';
  return `${item.label}: ${expr} = ${formatUSD(item.amount)}`;
}

export function buildFormulaSteps(platform, options = {}, result = null, mode = 'forward') {
  const isReverse = mode === 'reverse';
  const computed =
    result ||
    (isReverse
      ? calculateReversePrice(platform, options.targetNet ?? options.gross ?? options.amount ?? 0, options)
      : calculateTakeHome(platform, options));

  if (isReverse) {
    const gross = computed.requiredGross ?? 0;
    const target = roundCents(
      Number(options.targetNet ?? options.gross ?? options.amount ?? computed.actualNet ?? 0)
    );
    if (gross <= 0 || target <= 0) {
      return ['Enter a target take-home above $0.00 to solve the required price.'];
    }

    const activeItems = getActiveFeeItems(platform, options);
    const totalRatePct = roundCents(activeItems.reduce((sum, item) => sum + item.ratePct, 0));
    const totalFixed = roundCents(activeItems.reduce((sum, item) => sum + item.fixed, 0));
    const numerator = totalFixed > 0 ? `(${formatUSD(target)} + ${formatUSD(totalFixed)})` : formatUSD(target);

    const steps = [
      `Target take-home: ${formatUSD(target)}`,
      `Solve gross: ${numerator} ÷ (1 − ${totalRatePct}%) → ${formatUSD(gross)}`
    ];

    for (const item of computed.breakdown) {
      steps.push(formatFeeLineStep(item, gross));
    }

    steps.push(
      `Verify forward: ${formatUSD(gross)} − ${formatUSD(computed.totalFees)} = ${formatUSD(computed.actualNet)} net (${formatPct(computed.effectiveRatePct)} effective)`
    );

    return steps;
  }

  const gross = computed.gross ?? 0;
  if (gross <= 0) {
    return ['Enter a sale price above $0.00 to calculate itemized fees.'];
  }

  const steps = [];
  for (const item of computed.breakdown) {
    steps.push(formatFeeLineStep(item, gross));
  }

  if (computed.breakdown.length > 1) {
    const sumExpr = computed.breakdown.map((item) => formatUSD(item.amount)).join(' + ');
    steps.push(`Total fees: ${sumExpr} = ${formatUSD(computed.totalFees)} (${formatPct(computed.effectiveRatePct)})`);
  } else {
    steps.push(`Total fees: ${formatUSD(computed.totalFees)} (${formatPct(computed.effectiveRatePct)})`);
  }

  steps.push(`Net take-home: ${formatUSD(gross)} − ${formatUSD(computed.totalFees)} = ${formatUSD(computed.netAmount)}`);
  return steps;
}

function nextEndingDigit(val, digit) {
  let candidate = Math.floor(val / 10) * 10 + digit;
  while (candidate <= val + 0.005) candidate += 10;
  return candidate;
}

function nextMultiple(val, step) {
  return Math.ceil((val + 0.005) / step) * step;
}

export function suggestRoundPrices(platform, targetNet, options = {}) {
  const target = roundCents(Number(targetNet) > 0 ? Number(targetNet) : 0);
  if (target <= 0) return [];

  const rev = calculateReversePrice(platform, target, options);
  const g = rev.requiredGross;
  if (g <= 0) return [];

  const maxDelta = Math.max(10, roundCents(g * 0.16));
  const rawCandidates = [];

  const wholeCeil = Math.ceil(g);
  if (wholeCeil > g + 0.005) {
    rawCandidates.push(wholeCeil);
  }

  if (g < 20) {
    rawCandidates.push(nextEndingDigit(g, 5), nextEndingDigit(g, 9), nextMultiple(g, 5));
  } else if (g < 200) {
    rawCandidates.push(nextEndingDigit(g, 5), nextEndingDigit(g, 9), nextMultiple(g, 10));
  } else if (g < 1000) {
    rawCandidates.push(
      nextMultiple(g, 5),
      nextEndingDigit(g, 9),
      nextMultiple(g, 10),
      nextMultiple(g, 25),
      nextMultiple(g, 50)
    );
  } else {
    rawCandidates.push(
      nextMultiple(g, 10),
      nextMultiple(g, 25),
      nextMultiple(g, 50),
      nextMultiple(g, 100)
    );
  }

  const uniqueSorted = [...new Set(rawCandidates)]
    .filter((price) => price > g + 0.005 && price - g <= maxDelta)
    .sort((a, b) => a - b);

  const minGap = g >= 500 ? 10 : g >= 100 ? 4 : 2;
  const picked = [];

  for (const price of uniqueSorted) {
    if (picked.length === 0) {
      picked.push(price);
    } else if (picked.length === 1 && price - picked[0] >= minGap) {
      picked.push(price);
      break;
    }
  }

  const results = [];
  for (const price of picked) {
    const res = calculateTakeHome(platform, { ...options, gross: price });
    if (res.netAmount >= target) {
      results.push({
        price,
        netAmount: res.netAmount,
        totalFees: res.totalFees,
        effectiveRate: res.effectiveRatePct,
        extraNet: roundCents(res.netAmount - target)
      });
    }
  }

  return results;
}

export function computeBreakeven(platA, platB, options = {}) {
  const itemsA = getActiveFeeItems(platA, options);
  const itemsB = getActiveFeeItems(platB, options);

  const rateA = itemsA.reduce((sum, item) => sum + item.ratePct / 100, 0);
  const fixedA = itemsA.reduce((sum, item) => sum + item.fixed, 0);
  const rateB = itemsB.reduce((sum, item) => sum + item.ratePct / 100, 0);
  const fixedB = itemsB.reduce((sum, item) => sum + item.fixed, 0);

  const nameA = platA.shortName || platA.name;
  const nameB = platB.shortName || platB.name;
  const rateDiff = rateA - rateB;
  const fixedDiff = fixedB - fixedA;

  if (Math.abs(rateDiff) < 1e-9) {
    if (Math.abs(fixedDiff) < 1e-9) {
      return {
        hasCrossover: false,
        crossoverPrice: null,
        cheaperBelow: null,
        cheaperAbove: null,
        summary: `${nameA} and ${nameB} charge identical fees at every price under these settings.`
      };
    }

    const cheaper = fixedA < fixedB ? platA : platB;
    const cheaperName = cheaper.shortName || cheaper.name;
    return {
      hasCrossover: false,
      crossoverPrice: null,
      cheaperBelow: cheaper.id,
      cheaperAbove: cheaper.id,
      summary: `${cheaperName} is cheaper at every price point (${formatUSD(Math.abs(fixedA - fixedB))} lower fixed fee per order).`
    };
  }

  const rawCrossover = fixedDiff / rateDiff;

  if (rawCrossover <= 0.01) {
    const feeA100 = rateA * 100 + fixedA;
    const feeB100 = rateB * 100 + fixedB;
    const cheaper = feeA100 < feeB100 ? platA : platB;
    const pricier = feeA100 < feeB100 ? platB : platA;
    const cheaperName = cheaper.shortName || cheaper.name;
    const pricierName = pricier.shortName || pricier.name;

    return {
      hasCrossover: false,
      crossoverPrice: null,
      cheaperBelow: cheaper.id,
      cheaperAbove: cheaper.id,
      summary: `${cheaperName} is cheaper than ${pricierName} at every price point under these settings.`
    };
  }

  const crossoverPrice = roundCents(rawCrossover);
  const belowPlat = fixedA < fixedB ? platA : platB;
  const abovePlat = rateA < rateB ? platA : platB;
  const belowName = belowPlat.shortName || belowPlat.name;
  const aboveName = abovePlat.shortName || abovePlat.name;

  return {
    hasCrossover: true,
    crossoverPrice,
    cheaperBelow: belowPlat.id,
    cheaperAbove: abovePlat.id,
    summary: `Break-even at ${formatUSD(crossoverPrice)}: ${belowName} costs less below ${formatUSD(crossoverPrice)}, ${aboveName} costs less above it.`
  };
}
