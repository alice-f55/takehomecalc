import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';
import {
  calculateTakeHome,
  calculateReversePrice,
  comparePlatforms,
  buildFormulaSteps,
  suggestRoundPrices,
  computeBreakeven,
  formatUSD,
  formatPct
} from './src/calc.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.join(__dirname, 'dist');
const ASSETS_DIR = path.join(DIST_DIR, 'assets');
const FONTS_DIR = path.join(ASSETS_DIR, 'fonts');

const FONT_FILES = [
  'newsreader/files/newsreader-latin-500-normal.woff2',
  'newsreader/files/newsreader-latin-600-normal.woff2',
  'ibm-plex-sans/files/ibm-plex-sans-latin-400-normal.woff2',
  'ibm-plex-sans/files/ibm-plex-sans-latin-500-normal.woff2',
  'ibm-plex-sans/files/ibm-plex-sans-latin-600-normal.woff2',
  'ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff2',
  'ibm-plex-mono/files/ibm-plex-mono-latin-500-normal.woff2'
];

const MOON_ICON =
  '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13.2 9.8A5.5 5.5 0 0 1 6.2 2.8a5.5 5.5 0 1 0 7 7Z"/></svg>';

function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function safeJsonLd(obj) {
  return JSON.stringify(obj).replaceAll('<', '\\u003c');
}

function shortHash(content) {
  return crypto.createHash('sha256').update(content).digest('hex').slice(0, 8);
}

function formatWholeUSD(value) {
  const num = Number(value) || 0;
  return `$${num.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
}

function formatVerifiedMonth(isoDate) {
  const match = String(isoDate || '').match(/^(\d{4})-(\d{2})/);
  if (!match) return String(isoDate || 'Dec 2026');
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const monthIdx = Number(match[2]) - 1;
  return months[monthIdx] ? `${months[monthIdx]} ${match[1]}` : String(isoDate);
}

function getPlatformModelKind(platform) {
  if (platform.isMoR) return 'mor';
  if (/marketplace/i.test(platform.category || '')) return 'marketplace';
  return 'processor';
}

function getPlatformModelLabel(platform) {
  const kind = getPlatformModelKind(platform);
  if (kind === 'mor') return 'MoR';
  if (kind === 'marketplace') return 'Marketplace';
  return 'Processor';
}

function getPlatformModelShortLabel(platform) {
  const kind = getPlatformModelKind(platform);
  if (kind === 'mor') return 'MoR';
  if (kind === 'marketplace') return 'Mkt';
  return 'Proc';
}

function renderModelBadge(platform) {
  const kind = getPlatformModelKind(platform);
  if (kind === 'mor') return '<span class="badge badge-mor">MoR</span>';
  if (kind === 'marketplace') return '<span class="badge badge-mkt">Marketplace</span>';
  return '<span class="badge badge-proc">Processor</span>';
}

function computeBasePath(baseUrl) {
  const pathname = new URL(baseUrl).pathname.replace(/\/+$/, '');
  return pathname ? `${pathname}/` : '/';
}

function canonicalUrl(baseUrl, relRoute) {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  if (!relRoute || relRoute === '/') return `${cleanBase}/`;
  const cleanRoute = relRoute.replace(/^\/+/, '').replace(/\/+$/, '');
  return `${cleanBase}/${cleanRoute}/`;
}

function formatRuleFormula(item) {
  const parts = [];
  if (item.ratePct > 0) parts.push(`${item.ratePct}%`);
  if (item.fixed > 0) parts.push(`$${item.fixed.toFixed(2)}`);
  return parts.length ? parts.join(' + ') : '$0.00';
}

function renderSplitBarHtml(result, platform) {
  const gross = result.requiredGross ?? result.gross ?? 0;
  const net = result.actualNet ?? result.netAmount ?? 0;
  const baseIds = new Set((platform.fees.base || []).map((b) => b.id));

  let baseFees = 0;
  let addonFees = 0;
  for (const item of result.breakdown) {
    if (baseIds.has(item.id) || item.id === 'gumroadDiscover') baseFees += item.amount;
    else addonFees += item.amount;
  }

  const netPct = gross > 0 ? Math.max(0, Math.min(100, (net / gross) * 100)) : 0;
  const basePct = gross > 0 ? Math.max(0, Math.min(100 - netPct, (baseFees / gross) * 100)) : 0;
  const addonPct =
    gross > 0 ? Math.max(0, Math.min(100 - netPct - basePct, (addonFees / gross) * 100)) : 0;

  const addonLegend =
    addonFees > 0
      ? `<span><span class="split-dot" style="background:var(--notice)"></span>Add-ons ${formatPct(addonPct)}</span>`
      : '';

  return `<div class="split-legend"><span><span class="split-dot" style="background:var(--accent)"></span>Net ${formatPct(netPct)}</span><span><span class="split-dot" style="background:var(--deduction)"></span>Base fees ${formatPct(basePct)}</span>${addonLegend}</div><div class="split-track" role="img" aria-label="Split bar: ${formatPct(netPct)} net take-home and ${formatPct(result.effectiveRatePct)} total fees"><div class="split-seg-net" style="width:${netPct.toFixed(2)}%"></div><div class="split-seg-base" style="width:${basePct.toFixed(2)}%"></div><div class="split-seg-addon" style="width:${addonPct.toFixed(2)}%"></div></div>`;
}

function renderBreakdownRowsHtml(result, mode) {
  const gross = result.requiredGross ?? result.gross ?? 0;
  const net = result.actualNet ?? result.netAmount ?? 0;

  const rows = [
    `<tr><td>${mode === 'reverse' ? 'Required list price' : 'Gross sale price'}</td><td class="num">-</td><td class="num"><strong>${formatUSD(gross)}</strong></td></tr>`
  ];

  for (const item of result.breakdown) {
    rows.push(
      `<tr><td>${escapeHtml(item.label)}</td><td class="num">${formatRuleFormula(item)}</td><td class="num delta-neg">-${formatUSD(item.amount)}</td></tr>`
    );
  }

  rows.push(
    `<tr class="receipt-total-row"><td>Total fees</td><td class="num">${formatPct(result.effectiveRatePct)}</td><td class="num delta-neg">-${formatUSD(result.totalFees)}</td></tr>`,
    `<tr class="receipt-net-row"><td>Net take-home</td><td class="num">${gross > 0 ? formatPct((net / gross) * 100) : '0.00%'}</td><td class="num delta-pos">${formatUSD(net)}</td></tr>`
  );

  return rows.join('');
}

function renderFormulaProofHtml(id, summaryText, platform, options, result, mode) {
  const steps = buildFormulaSteps(platform, options, result, mode === 'reverse' ? 'reverse' : 'forward');
  const stepsHtml = steps.map((line) => `<li>${escapeHtml(line)}</li>`).join('');
  const sourceHtml = platform.sourceUrl
    ? `<span>Source: <a href="${escapeHtml(platform.sourceUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(platform.sourceLabel || platform.name)}</a></span><span>Verified ${escapeHtml(platform.verifiedDate || '2026')}</span>`
    : '';

  return `
    <details id="${escapeHtml(id)}" class="formula-proof">
      <summary>${escapeHtml(summaryText)}</summary>
      <div class="formula-body">
        <ol class="formula-steps" data-formula-steps>${stepsHtml}</ol>
        <div class="formula-source" data-formula-source>${sourceHtml}</div>
      </div>
    </details>
  `;
}

function renderGotchasHtml(platform) {
  const items = Array.isArray(platform.gotchas) ? platform.gotchas : [];
  if (!items.length) {
    return '<div id="platform-gotchas" class="gotchas-box" hidden></div>';
  }
  return `
    <div id="platform-gotchas" class="gotchas-box">
      <p class="gotchas-title">${escapeHtml(platform.shortName)} fee notes</p>
      <ul class="gotchas-list">
        ${items.map((note) => `<li>${escapeHtml(note)}</li>`).join('')}
      </ul>
    </div>
  `;
}

function renderRoundingHintsHtml(platform, targetNet, options, isReverse) {
  if (!isReverse || !(targetNet > 0)) {
    return '<div id="rounding-hints" class="rounding-strip" hidden></div>';
  }
  const suggestions = suggestRoundPrices(platform, targetNet, options);
  if (!suggestions.length) {
    return '<div id="rounding-hints" class="rounding-strip" hidden></div>';
  }
  return `
    <div id="rounding-hints" class="rounding-strip">
      <div class="rounding-strip-title">Cleaner retail price points above ${formatUSD(targetNet)} net</div>
      <div class="rounding-options">
        ${suggestions
          .map(
            (item) =>
              `<button type="button" class="rounding-btn" data-round-price="${item.price}"><span class="rounding-btn-price">Charge $${item.price}</span><span class="rounding-btn-meta">Keep ${formatUSD(item.netAmount)} (+${formatUSD(item.extraNet)}) &middot; ${formatPct(item.effectiveRate)}</span></button>`
          )
          .join('')}
      </div>
    </div>
  `;
}

function renderExtrasHtml(platformsToShow) {
  const blocks = [];
  for (const platform of platformsToShow) {
    for (const extra of platform.fees.extras || []) {
      const prefixLabel = platformsToShow.length > 1 ? `${platform.shortName}: ` : '';
      if (extra.type === 'checkbox') {
        blocks.push(
          `<label class="toggle-item"><input type="checkbox" data-extra-id="${escapeHtml(extra.id)}"><span class="toggle-meta"><span class="toggle-title">${escapeHtml(prefixLabel + extra.label)}</span><span class="toggle-desc">${escapeHtml(extra.description || '')}</span></span></label>`
        );
      } else if (extra.type === 'select') {
        const optionsHtml = (extra.options || [])
          .map(
            (opt, idx) =>
              `<option value="${escapeHtml(opt.value)}"${idx === 0 ? ' selected' : ''}>${escapeHtml(opt.label)}</option>`
          )
          .join('');
        blocks.push(
          `<div class="field"><label for="extra-${escapeHtml(extra.id)}">${escapeHtml(prefixLabel + extra.label)}</label><select id="extra-${escapeHtml(extra.id)}" data-extra-select="${escapeHtml(extra.id)}">${optionsHtml}</select>${extra.description ? `<div class="toggle-desc" style="margin-top:4px">${escapeHtml(extra.description)}</div>` : ''}</div>`
        );
      }
    }
  }
  return blocks.join('');
}

function renderAdSlot(config) {
  const client = (config.adsenseClientId || '').trim();
  const slot = (config.adsenseSlotId || '').trim();
  if (!client || !slot) {
    return '';
  }
  return `
    <div class="ad-slot" aria-label="Advertisement">
      <ins class="adsbygoogle"
           style="display:block"
           data-ad-client="${escapeHtml(client)}"
           data-ad-slot="${escapeHtml(slot)}"
           data-ad-format="auto"
           data-full-width-responsive="true"></ins>
      <script>(adsbygoogle = window.adsbygoogle || []).push({});</script>
    </div>
  `;
}

function computeSingleKitCtaData(platforms, activePlatform, result, options, mode) {
  const byId = new Map(platforms.map((p) => [p.id, p]));
  const grossOrder = result.requiredGross ?? result.gross ?? 0;
  const monthlySales = Math.max(1, Math.round(Number(options.monthlySales) || 50));
  const annualOrders = monthlySales * 12;

  const baseAltOpts = {
    gross: grossOrder,
    targetNet: options.targetNet ?? grossOrder,
    monthlySales,
    isInternational: Boolean(options.isInternational),
    hasFx: Boolean(options.hasFx)
  };

  if (activePlatform.id === 'lemonsqueezy') {
    const paddle = byId.get('paddle');
    const polar = byId.get('polar');
    const paddleRes =
      mode === 'reverse'
        ? calculateReversePrice(paddle, baseAltOpts.targetNet, baseAltOpts)
        : calculateTakeHome(paddle, baseAltOpts);
    const polarRes =
      mode === 'reverse'
        ? calculateReversePrice(polar, baseAltOpts.targetNet, baseAltOpts)
        : calculateTakeHome(polar, baseAltOpts);

    const bestLiveAlt = polarRes.annualFees <= paddleRes.annualFees ? { p: polar, r: polarRes } : { p: paddle, r: paddleRes };
    const liveDiff = Math.max(0, result.annualFees - bestLiveAlt.r.annualFees);

    // Realistic SaaS mix (45% intl, 20% PayPal, 80% subscription) on Lemon Squeezy vs active MoR
    const lsRealisticAnnual = annualOrders * (grossOrder * 0.06375 + 0.5);
    const polarRealisticAnnual = annualOrders * (grossOrder * 0.04675 + 0.4);
    const paddleRealisticAnnual = annualOrders * (grossOrder * 0.05 + 0.5);
    const bestRealisticName = polarRealisticAnnual <= paddleRealisticAnnual ? 'Polar.sh' : 'Paddle';
    const realisticSavings = Math.max(0, lsRealisticAnnual - Math.min(polarRealisticAnnual, paddleRealisticAnnual));

    const showSavings = Math.max(liveDiff, realisticSavings);
    const targetName = liveDiff >= realisticSavings ? bestLiveAlt.p.shortName : bestRealisticName;
    const roi = showSavings >= 14 ? Math.round(showSavings / 7) : 0;

    return {
      variant: 'sunset',
      badge: roi >= 2 ? `Mar 31, 2027 Sunset · ${roi.toLocaleString('en-US')}x ROI on $7` : 'Mar 31, 2027 Sunset',
      title:
        showSavings >= 14
          ? `Lemon Squeezy winds down Mar 31, 2027 — save ~${formatWholeUSD(showSavings)}/yr moving to ${targetName}`
          : `Plan your Lemon Squeezy migration before March 31, 2027`,
      body:
        'Once international (+1.5%), PayPal (+1.5%), and subscription (+0.5%) add-ons stack, migration pays back fast. Get the 7-sheet ROI workbook, 90-day SOP, webhook event map, and 2 customer email templates ($7).'
    };
  }

  const highFeeIds = new Set(['gumroad', 'etsy', 'fiverr', 'upwork', 'paypal']);
  if (highFeeIds.has(activePlatform.id)) {
    let bestAlt = null;
    if (activePlatform.id === 'gumroad' || activePlatform.id === 'etsy') {
      const candidates = [byId.get('polar'), byId.get('paddle')].filter(Boolean);
      for (const cand of candidates) {
        const res =
          mode === 'reverse'
            ? calculateReversePrice(cand, baseAltOpts.targetNet, baseAltOpts)
            : calculateTakeHome(cand, baseAltOpts);
        if (!bestAlt || res.annualFees < bestAlt.result.annualFees) {
          bestAlt = { platform: cand, result: res };
        }
      }
    } else {
      const stripe = byId.get('stripe');
      if (stripe) {
        const res =
          mode === 'reverse'
            ? calculateReversePrice(stripe, baseAltOpts.targetNet, baseAltOpts)
            : calculateTakeHome(stripe, baseAltOpts);
        bestAlt = { platform: stripe, result: res };
      }
    }

    const annualDiff = bestAlt ? Math.max(0, result.annualFees - bestAlt.result.annualFees) : 0;
    const roi = annualDiff >= 14 ? Math.round(annualDiff / 7) : 0;

    if (bestAlt && annualDiff >= 14) {
      return {
        variant: 'savings',
        badge: `${roi.toLocaleString('en-US')}x ROI on $7`,
        title: `You're paying ~${formatWholeUSD(annualDiff)}/yr more in fees vs ${bestAlt.platform.name}`,
        body:
          'Model blended intl/FX mix, refund fee drag, 4-tier SKU P&L, and your migration payback period offline in the 7-sheet Excel & Google Sheets Kit ($7).'
      };
    }
  }

  return {
    variant: 'pro',
    badge: '7-Sheet Excel + Playbook · $7',
    title: `Go beyond single-price math for ${activePlatform.name}`,
    body:
      'This web ledger prices one SKU at a time. Model 4-tier SKU P&L, blended international & refund drag, affiliate cuts, and global VAT/MoR thresholds offline in Excel & Google Sheets.'
  };
}

function renderDynamicKitCtaHtml(config, ctaData) {
  const productUrl = (config.productUrl || '').trim() || '#pricing-kit';
  const extAttrs = productUrl.startsWith('http') ? ' target="_blank" rel="noopener noreferrer"' : '';
  return `
    <div id="dynamic-kit-cta" class="kit-cta kit-cta-${escapeHtml(ctaData.variant)}">
      <div class="kit-cta-body">
        <span class="kit-cta-badge">${escapeHtml(ctaData.badge)}</span>
        <p class="kit-cta-title">${escapeHtml(ctaData.title)}</p>
        <p class="kit-cta-desc">${escapeHtml(ctaData.body)}</p>
      </div>
      <div class="kit-cta-actions">
        <a class="btn btn-primary kit-cta-btn" href="${escapeHtml(productUrl)}"${extAttrs}>Get the 2026 Kit &mdash; $7</a>
        <a class="kit-cta-link" href="#pricing-kit">Preview 7 sheets &darr;</a>
      </div>
    </div>
  `;
}

function computeCompareKitCtaData(platA, platB, resA, resB, defaultPrice, defaultVolume) {
  const annualDiff = Math.abs(resA.annualFees - resB.annualFees);
  const hasLemon = platA.id === 'lemonsqueezy' || platB.id === 'lemonsqueezy';

  if (hasLemon) {
    const annualOrders = Math.max(1, Number(defaultVolume) || 100) * 12;
    const grossOrder = Math.max(resA.gross || 0, resB.gross || 0, Number(defaultPrice) || 49);
    const other = platA.id === 'lemonsqueezy' ? platB : platA;
    const lsRealistic = annualOrders * (grossOrder * 0.06375 + 0.5);
    const otherRate =
      other.id === 'polar' ? 0.04675 : other.id === 'paddle' ? 0.05 : other.id === 'stripe' ? 0.03825 : 0.05;
    const otherFixed = other.id === 'polar' ? 0.4 : other.id === 'stripe' ? 0.3 : 0.5;
    const otherRealistic = annualOrders * (grossOrder * otherRate + otherFixed);
    const realisticSavings = Math.max(0, lsRealistic - otherRealistic);
    const headlineSav = Math.max(annualDiff, realisticSavings);
    const roi = headlineSav >= 14 ? Math.round(headlineSav / 7) : 0;

    return {
      variant: 'sunset',
      badge: roi >= 2 ? `Mar 31, 2027 Sunset · ${roi.toLocaleString('en-US')}x ROI on $7` : 'Mar 31, 2027 Sunset',
      title:
        headlineSav >= 14
          ? `Lemon Squeezy -> ${other.shortName}: ~${formatWholeUSD(headlineSav)}/yr realistic fee gap before the 2027 cutoff`
          : `Plan your Lemon Squeezy -> ${other.shortName} cutover before March 31, 2027`,
      body:
        'Model stacked intl (+1.5%), PayPal (+1.5%), and subscription (+0.5%) add-ons, dev migration hours, and churn payback — plus get the 90-day SOP, webhook event map & customer emails in the $7 Kit.'
    };
  }

  if (annualDiff >= 14) {
    const winner = resA.annualFees < resB.annualFees ? platA : platB;
    const loser = resA.annualFees < resB.annualFees ? platB : platA;
    const roi = Math.round(annualDiff / 7);
    return {
      variant: 'savings',
      badge: `${roi.toLocaleString('en-US')}x ROI on $7`,
      title: `${formatUSD(annualDiff)}/yr fee spread between ${winner.shortName} and ${loser.shortName}`,
      body:
        'Test blended international/FX mix, refund fee drag, 4-tier SKU P&L, migration payback days, and global VAT compliance thresholds offline in the 7-sheet Excel & Google Sheets Kit ($7).'
    };
  }

  return {
    variant: 'pro',
    badge: '7-Sheet Excel + Playbook · $7',
    title: `Stress-test ${platA.shortName} vs ${platB.shortName} across your full SKU lineup`,
    body:
      'Go beyond one-price math: model blended intl/refund fee drag, 4-tier unit economics, affiliate cuts, and global VAT/MoR thresholds offline in Excel & Google Sheets.'
  };
}

function renderSheetStrip(config, heading, copy) {
  const hasProduct = Boolean(config.productUrl && config.productUrl.trim());
  const kofiHref = hasProduct ? config.productUrl : '#pricing-kit';
  const extAttrs = hasProduct ? ' target="_blank" rel="noopener noreferrer"' : '';

  return `
    <section id="pricing-kit" class="sheet-strip kit-showcase" aria-labelledby="pricing-kit-heading">
      <div class="kit-showcase-head">
        <div class="sheet-strip-copy">
          <span class="kit-kicker">2026 Offline Workbook + Field Playbook</span>
          <h3 id="pricing-kit-heading">${escapeHtml(heading)}</h3>
          <p>${escapeHtml(copy)}</p>
        </div>
        <div class="sheet-strip-actions kit-actions-stack">
          <div class="kit-primary-wrap">
            <a class="btn btn-primary btn-kit-lg" href="${escapeHtml(kofiHref)}"${extAttrs}>Get the 2026 Excel + Playbook Kit &mdash; $7</a>
            <span class="kit-subtext">One-time &middot; .xlsx + Playbook PDF &middot; Excel &amp; Google Sheets</span>
          </div>
          <button type="button" class="btn-export-secondary" id="export-csv-btn">Export current 9-row CSV</button>
        </div>
      </div>

      <div class="kit-preview" data-kit-preview>
        <div class="kit-tabs" role="tablist" aria-label="Preview workbook sheets and playbook">
          <button type="button" class="kit-tab active" role="tab" id="kit-tab-dashboard" aria-selected="true" aria-controls="kit-panel-dashboard" data-kit-tab="dashboard">Dashboard</button>
          <button type="button" class="kit-tab" role="tab" id="kit-tab-blended" aria-selected="false" aria-controls="kit-panel-blended" data-kit-tab="blended">Blended Pricing</button>
          <button type="button" class="kit-tab" role="tab" id="kit-tab-pl" aria-selected="false" aria-controls="kit-panel-pl" data-kit-tab="pl">Multi-Tier P&amp;L</button>
          <button type="button" class="kit-tab" role="tab" id="kit-tab-migration" aria-selected="false" aria-controls="kit-panel-migration" data-kit-tab="migration">Migration ROI</button>
          <button type="button" class="kit-tab" role="tab" id="kit-tab-vat" aria-selected="false" aria-controls="kit-panel-vat" data-kit-tab="vat">VAT Thresholds</button>
          <button type="button" class="kit-tab" role="tab" id="kit-tab-playbook" aria-selected="false" aria-controls="kit-panel-playbook" data-kit-tab="playbook">Migration Playbook</button>
        </div>

        <div class="kit-panel" role="tabpanel" id="kit-panel-dashboard" aria-labelledby="kit-tab-dashboard" data-kit-panel="dashboard">
          <div class="kit-panel-meta">
            <span>Sheet <code>0_Dashboard</code> &amp; <code>1_Rate_Cards_2026</code></span>
            <span>Sample: 120 orders/mo &middot; $49 AOV &middot; 45% Intl &middot; 20% PayPal &middot; 80% Sub &middot; 3% Refund</span>
          </div>
          <div class="kit-mini-kpis">
            <div class="kit-mini-kpi"><span>Current Annual Fees (LS)</span><strong class="delta-neg">$5,218.20</strong></div>
            <div class="kit-mini-kpi"><span>Best Active MoR Saves</span><strong class="delta-pos">$1,343.52/yr</strong></div>
            <div class="kit-mini-kpi"><span>Current Annual Net</span><strong>$63,225.00</strong></div>
            <div class="kit-mini-kpi"><span>Formula Engine</span><strong>919 live formulas</strong></div>
          </div>
          <div class="kit-table-wrap">
            <table class="kit-preview-table">
              <thead>
                <tr><th>Platform / Tier</th><th>MoR</th><th class="num">Blended Var</th><th class="num">Annual Fees</th><th class="num">Annual Net</th><th class="num">Delta vs Current</th></tr>
              </thead>
              <tbody>
                <tr><td>Polar.sh (Standard MoR)</td><td>Yes</td><td class="num">4.68%</td><td class="num delta-neg">$3,874.68</td><td class="num">$64,568.52</td><td class="num delta-pos">+$1,343.52/yr</td></tr>
                <tr><td>Paddle (All-In MoR)</td><td>Yes</td><td class="num">5.00%</td><td class="num delta-neg">$4,248.00</td><td class="num">$64,195.20</td><td class="num delta-pos">+$970.20/yr</td></tr>
                <tr class="is-highlight"><td>Lemon Squeezy (Sunsetting)</td><td>Yes</td><td class="num">6.38%</td><td class="num delta-neg">$5,218.20</td><td class="num">$63,225.00</td><td class="num">Baseline</td></tr>
                <tr><td>Gumroad (Direct)</td><td>Yes</td><td class="num">12.90%</td><td class="num delta-neg">$10,254.24</td><td class="num">$58,188.96</td><td class="num delta-neg">-$5,036.04/yr</td></tr>
              </tbody>
            </table>
          </div>
        </div>

        <div class="kit-panel" role="tabpanel" id="kit-panel-blended" aria-labelledby="kit-tab-blended" data-kit-panel="blended" hidden>
          <div class="kit-panel-meta">
            <span>Sheet <code>2_Blended_Pricing</code></span>
            <span>Exact reverse pricing + non-refundable refund drag (3%) + psychological charm pricing ($X5 / $X9)</span>
          </div>
          <div class="kit-table-wrap">
            <table class="kit-preview-table">
              <thead>
                <tr><th>Platform (Target $100 Net)</th><th class="num">Blended Rate</th><th class="num">Exact Price</th><th class="num">Refund-Adj.</th><th class="num">Charm ($X5/$X9)</th><th class="num">Extra Net Gained</th></tr>
              </thead>
              <tbody>
                <tr><td>Stripe + Stripe Tax</td><td class="num">4.33% + $0.30</td><td class="num">$104.83</td><td class="num">$104.99</td><td class="num"><strong>$105.00</strong></td><td class="num delta-pos">+$0.01 / +$3.84 ($109)</td></tr>
                <tr><td>Polar.sh (Standard MoR)</td><td class="num">4.68% + $0.40</td><td class="num">$105.32</td><td class="num">$105.49</td><td class="num"><strong>$109.00</strong></td><td class="num delta-pos">+$3.34 / sale</td></tr>
                <tr><td>Paddle (All-In MoR)</td><td class="num">5.00% + $0.50</td><td class="num">$105.79</td><td class="num">$105.97</td><td class="num"><strong>$109.00</strong></td><td class="num delta-pos">+$2.87 / sale</td></tr>
                <tr><td>Gumroad (Direct)</td><td class="num">12.90% + $0.80</td><td class="num">$115.73</td><td class="num">$116.27</td><td class="num"><strong>$119.00</strong></td><td class="num delta-pos">+$2.36 / sale</td></tr>
              </tbody>
            </table>
          </div>
        </div>

        <div class="kit-panel" role="tabpanel" id="kit-panel-pl" aria-labelledby="kit-tab-pl" data-kit-panel="pl" hidden>
          <div class="kit-panel-meta">
            <span>Sheet <code>3_MultiTier_PL</code></span>
            <span>4-Tier SKU portfolio (Starter $19, Pro $49, Team $149, Annual $399) with COGS, Affiliate %, Discounts, CAC &amp; $1,200/mo OpEx</span>
          </div>
          <div class="kit-table-wrap">
            <table class="kit-preview-table">
              <thead>
                <tr><th>Platform (Same 4-Tier Portfolio)</th><th>MoR</th><th class="num">Annual Gross</th><th class="num">Platform Fees</th><th class="num">Annual Net Profit</th><th class="num">Extra Profit vs Gumroad</th></tr>
              </thead>
              <tbody>
                <tr><td>Stripe (US Standard)</td><td>No</td><td class="num">$122,292.00</td><td class="num delta-neg">$6,318.06</td><td class="num"><strong>$19,648.26</strong></td><td class="num delta-pos">+$14,468.98/yr</td></tr>
                <tr class="is-highlight"><td>Polar.sh (Standard MoR)</td><td>Yes</td><td class="num">$122,292.00</td><td class="num delta-neg">$7,804.08</td><td class="num"><strong>$18,162.24</strong></td><td class="num delta-pos">+$12,982.96/yr</td></tr>
                <tr><td>Paddle (All-In MoR)</td><td>Yes</td><td class="num">$122,292.00</td><td class="num delta-neg">$8,524.20</td><td class="num"><strong>$17,442.12</strong></td><td class="num delta-pos">+$12,262.84/yr</td></tr>
                <tr><td>Gumroad (Direct)</td><td>Yes</td><td class="num">$122,292.00</td><td class="num delta-neg">$20,787.04</td><td class="num"><strong>$5,179.28</strong></td><td class="num">Baseline</td></tr>
              </tbody>
            </table>
          </div>
        </div>

        <div class="kit-panel" role="tabpanel" id="kit-panel-migration" aria-labelledby="kit-tab-migration" data-kit-panel="migration" hidden>
          <div class="kit-panel-meta">
            <span>Sheet <code>4_Migration_ROI</code></span>
            <span>Lemon Squeezy Mar 31, 2027 sunset simulator @ $8,000 MRR, $49 AOV, 45% Intl, 20% PayPal, 85% Sub + dev &amp; churn cost</span>
          </div>
          <div class="kit-table-wrap">
            <table class="kit-preview-table">
              <thead>
                <tr><th>Migration Target</th><th class="num">Blended Var</th><th class="num">Annual Fees</th><th class="num">Annual Savings</th><th class="num">3-Yr Savings</th><th class="num">3-Yr Net Gain</th></tr>
              </thead>
              <tbody>
                <tr><td>Lemon Squeezy (Current)</td><td class="num">6.40%</td><td class="num delta-neg">$7,122.00</td><td class="num">$0.00</td><td class="num">$0.00</td><td class="num">Baseline</td></tr>
                <tr><td>Paddle (All-In MoR)</td><td class="num">5.00%</td><td class="num">$5,778.00</td><td class="num delta-pos">$1,344.00/yr</td><td class="num delta-pos">$4,032.00</td><td class="num delta-pos">+$2,112.00</td></tr>
                <tr class="is-highlight"><td>Polar.sh (Standard MoR)</td><td class="num">4.68%</td><td class="num">$5,270.40</td><td class="num delta-pos">$1,851.60/yr</td><td class="num delta-pos">$5,554.80</td><td class="num delta-pos">+$3,634.80</td></tr>
                <tr><td>Stripe + Stripe Tax (DIY)</td><td class="num">4.33%</td><td class="num">$4,738.80</td><td class="num delta-pos">$2,383.20/yr</td><td class="num delta-pos">$7,149.60</td><td class="num delta-pos">+$5,229.60</td></tr>
              </tbody>
            </table>
          </div>
        </div>

        <div class="kit-panel" role="tabpanel" id="kit-panel-vat" aria-labelledby="kit-tab-vat" data-kit-panel="vat" hidden>
          <div class="kit-panel-meta">
            <span>Sheet <code>5_VAT_MoR_Thresholds</code></span>
            <span>10 global digital tax thresholds + automatic Red/Yellow/Green compliance alerts + exact DIY revenue breakeven</span>
          </div>
          <div class="kit-table-wrap">
            <table class="kit-preview-table">
              <thead>
                <tr><th>Jurisdiction</th><th>Statutory Threshold</th><th class="num">Sample Sales</th><th>Alert</th><th>MoR Coverage</th></tr>
              </thead>
              <tbody>
                <tr><td>EU (OSS Digital B2C VAT)</td><td>EUR 10,000 (EUR 0 non-EU)</td><td class="num">$14,000</td><td><span class="kit-pill kit-pill-red">RED: Exceeded</span></td><td>Covered by MoR</td></tr>
                <tr><td>United Kingdom (Overseas)</td><td>GBP 0 (Non-UK B2C)</td><td class="num">$6,500</td><td><span class="kit-pill kit-pill-red">RED: Exceeded</span></td><td>Covered by MoR</td></tr>
                <tr><td>Norway (VOEC Digital VAT)</td><td>NOK 50,000 (~$4,600)</td><td class="num">$3,800</td><td><span class="kit-pill kit-pill-yellow">YELLOW: &gt;75%</span></td><td>Covered by MoR</td></tr>
                <tr><td>US State Economic Nexus</td><td>$100,000 or 200 txns/state</td><td class="num">$38,000</td><td><span class="kit-pill kit-pill-green">GREEN: Below</span></td><td>Covered by MoR</td></tr>
              </tbody>
            </table>
          </div>
        </div>

        <div class="kit-panel" role="tabpanel" id="kit-panel-playbook" aria-labelledby="kit-tab-playbook" data-kit-panel="playbook" hidden>
          <div class="kit-panel-meta">
            <span>Companion PDF + Markdown Guide + Sheet <code>6_Migration_Checklist</code></span>
            <span>4 concise operational chapters + 27-step live progress tracker across 3 tracks</span>
          </div>
          <div class="kit-playbook-grid">
            <div class="kit-playbook-item">
              <strong>Ch. 1: Lemon Squeezy 2027 90-Day SOP</strong>
              <span>Phase-by-phase cutover schedule, exact webhook mapping (LS &rarr; Paddle &rarr; Polar.sh), and 2 copy-paste subscriber emails.</span>
            </div>
            <div class="kit-playbook-item">
              <strong>Ch. 2: Gumroad &amp; Etsy Dual-Track Strategy</strong>
              <span>Keep marketplace discovery traffic while routing owned-channel traffic to 4%&ndash;5% MoR checkouts.</span>
            </div>
            <div class="kit-playbook-item">
              <strong>Ch. 3: Reverse, Charm &amp; Sub-$15 Bundling</strong>
              <span>Refund-adjusted gross-up equations, $X5/$X9 margin lift, and fixed-fee bundle math under $15.</span>
            </div>
            <div class="kit-playbook-item">
              <strong>Ch. 4: 2-Minute MoR vs. Stripe+Tax Tree</strong>
              <span>Clear decision tree + 27-step checklist with dropdown statuses and live progress bar.</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  `;
}

function renderAffiliateSection(config) {
  const entries = Object.entries(config.affiliateLinks || {}).filter(([, item]) => item && item.url);
  if (!entries.length) return '';

  const cards = entries
    .map(
      ([, item]) => `
      <a class="partner-card" href="${escapeHtml(item.url)}" target="_blank" rel="sponsored noopener noreferrer">
        <span class="partner-card-title">${escapeHtml(item.label)} &nearr;</span>
        <span class="partner-card-meta">${escapeHtml(item.note)}</span>
      </a>
    `
    )
    .join('');

  return `
    <section class="links-section">
      <div class="section-head">
        <div>
          <h2>Alternatives and payout tools</h2>
          <p>Options for lowering FX conversion spreads, delegating VAT compliance, or running a standalone checkout.</p>
        </div>
      </div>
      <div class="partner-grid">${cards}</div>
      <p class="disclosure-note">
        Disclosure: Some outbound links above use referral parameters and may pay TakeHomeCalc a commission at no cost to you. Fee schedules and rankings are computed solely from published rates.
      </p>
    </section>
  `;
}

function renderSunsetNotice(basePath, lemonPlatform) {
  const notice =
    lemonPlatform?.sunsetNotice ||
    'Lemon Squeezy is closed to new signups and scheduled to wind down on March 31, 2027.';
  return `
    <div class="notice-strip" role="note" aria-label="Lemon Squeezy 2027 Sunset Notice">
      <div><strong>Lemon Squeezy wind-down (March 31, 2027):</strong> ${escapeHtml(notice)}</div>
      <div class="notice-strip-links">
        <a href="${basePath}compare/lemon-squeezy-vs-paddle/">Compare Paddle</a>
        <a href="${basePath}compare/lemon-squeezy-vs-polar/">Compare Polar.sh</a>
        <a href="${basePath}calculators/stripe-fee-calculator/">Stripe calculator</a>
      </div>
    </div>
  `;
}

function renderFaqs(faqs) {
  if (!faqs || !faqs.length) return '';
  return `
    <section class="section">
      <div class="section-head">
        <div>
          <h2>Common questions</h2>
          <p>Details on 2026 fee schedules, Merchant of Record tax handling, and reverse-pricing math.</p>
        </div>
      </div>
      <div class="faq-list">
        ${faqs
          .map(
            (faq, idx) => `
          <details class="faq-item"${idx === 0 ? ' open' : ''}>
            <summary>${escapeHtml(faq.q)}</summary>
            <p>${escapeHtml(faq.a)}</p>
          </details>
        `
          )
          .join('')}
      </div>
    </section>
  `;
}

function renderComparisonTableBlock(basePath, config, platforms, includeInspectCol = true, initialOpts = null) {
  const isReverse = initialOpts?.mode === 'reverse';
  const amount = Number(initialOpts?.amount) || 49;
  const monthlySales = Number(initialOpts?.monthlySales) || 50;

  const ranked = isReverse
    ? comparePlatforms(platforms, { targetNet: amount, monthlySales }, 'reverse')
    : comparePlatforms(platforms, { gross: amount, monthlySales }, 'takehome');

  const baselinePlatformId = initialOpts?.baselinePlatformId || ranked[0]?.platform.id;
  const baselineEntry = ranked.find((r) => r.platform.id === baselinePlatformId) || ranked[0];
  const baselineAnnualFees = baselineEntry ? baselineEntry.result.annualFees : 0;

  const morCount = platforms.filter((p) => p.isMoR).length;
  const procCount = platforms.filter((p) => /processor/i.test(p.category || '')).length;
  const mktCount = platforms.filter((p) => /marketplace/i.test(p.category || '')).length;

  const initialRows = ranked
    .map(({ platform: p, result: res }, idx) => {
      const primaryVal = isReverse ? formatUSD(res.requiredGross) : formatUSD(res.netAmount);
      const isSelected = p.id === baselinePlatformId;
      const isBest = idx === 0;
      const savingsDelta = baselineAnnualFees - res.annualFees;
      let deltaHtml = '<span class="badge badge-proc">Baseline</span>';
      if (!isSelected) {
        if (Math.abs(savingsDelta) < 0.01) {
          deltaHtml = '<span class="num">$0.00/yr</span>';
        } else if (savingsDelta > 0) {
          deltaHtml = `<span class="delta-pos num">Save ${formatUSD(savingsDelta)}/yr</span>`;
        } else {
          deltaHtml = `<span class="delta-neg num">+${formatUSD(Math.abs(savingsDelta))}/yr</span>`;
        }
      }
      return `
        <tr class="${isSelected ? 'row-selected' : ''} ${isBest ? 'row-best' : ''}">
          <td>
            <div class="platform-cell">
              <a href="${basePath}calculators/${p.id}-fee-calculator/">${escapeHtml(p.name)}</a>
              <div class="platform-badges">
                ${renderModelBadge(p)}
                ${p.sunsetNotice ? '<span class="badge badge-sunset">Sunsetting 2027</span>' : ''}
                ${isBest ? '<span class="badge badge-best">Lowest fee</span>' : ''}
              </div>
            </div>
          </td>
          <td class="mono rate-col">${escapeHtml(p.headlineFee)}</td>
          <td class="num"><strong>${primaryVal}</strong></td>
          <td class="num delta-neg">${formatUSD(res.totalFees)}</td>
          <td class="num">${formatPct(res.effectiveRatePct)}</td>
          <td class="num">${formatUSD(res.monthlyNet)}</td>
          <td class="num">${formatUSD(res.annualFees)}</td>
          <td class="num">${deltaHtml}</td>
          ${
            includeInspectCol
              ? `<td class="num"><button type="button" class="btn btn-sm" data-pick-platform="${escapeHtml(p.id)}">${isSelected ? 'Active' : 'Open'}</button></td>`
              : ''
          }
        </tr>
      `;
    })
    .join('');

  return `
    <section class="section" id="compare-all">
      <div class="section-head">
        <div>
          <h2>${isReverse ? `All 9 platforms ranked for ${formatWholeUSD(amount)} target net` : 'All 9 platforms compared'}</h2>
          <p>Ranked live from your inputs above. Click column headers to sort or filter by business model.</p>
        </div>
      </div>
      <div class="table-toolbar">
        <div class="filter-tabs" role="group" aria-label="Filter platforms by category">
          <button type="button" class="filter-tab active" data-filter-category="all" aria-pressed="true">All (${platforms.length})</button>
          <button type="button" class="filter-tab" data-filter-category="mor" aria-pressed="false">MoR (${morCount})</button>
          <button type="button" class="filter-tab" data-filter-category="processor" aria-pressed="false">Processors (${procCount})</button>
          <button type="button" class="filter-tab" data-filter-category="marketplace" aria-pressed="false">Marketplaces (${mktCount})</button>
        </div>
      </div>
      <div class="table-wrap">
        <table id="comparison-table" class="ledger-table">
          <thead>
            <tr>
              <th aria-sort="none"><button type="button" class="sort-btn" data-sort-key="name">Platform</button></th>
              <th>Published Rate</th>
              <th class="num" aria-sort="${isReverse ? 'ascending' : 'descending'}"><button type="button" class="sort-btn" data-sort-key="primary" data-sort-dir="${isReverse ? 'asc' : 'desc'}" data-col-primary>${isReverse ? 'Required Price' : 'Net Take-Home'}</button></th>
              <th class="num" aria-sort="none"><button type="button" class="sort-btn" data-sort-key="fees">Total Fees</button></th>
              <th class="num" aria-sort="none"><button type="button" class="sort-btn" data-sort-key="rate">Effective %</button></th>
              <th class="num" aria-sort="none"><button type="button" class="sort-btn" data-sort-key="monthly">Monthly Net</button></th>
              <th class="num" aria-sort="none"><button type="button" class="sort-btn" data-sort-key="annual">Annual Fees</button></th>
              <th class="num">Annual Delta</th>
              ${includeInspectCol ? '<th class="num">Action</th>' : ''}
            </tr>
          </thead>
          <tbody>${initialRows}</tbody>
        </table>
      </div>
      ${renderSheetStrip(
        config,
        '2026 Pricing & Platform Migration Kit — $7',
        '7-sheet Excel & Google Sheets workbook (919 live formulas, zero macros) plus the 4-chapter Migration Playbook PDF. Preview every sheet below.'
      )}
    </section>
  `;
}

function renderSingleCalculatorWidget(platforms, activePlatform, pageType, initialOpts = {}, config = {}) {
  const isReverse = initialOpts.mode === 'reverse';
  const amount = Number(initialOpts.amount) || activePlatform.defaultPrice || 49;
  const monthlySales = Number(initialOpts.monthlySales) || 50;
  const calcOpts = isReverse
    ? { targetNet: amount, monthlySales }
    : { gross: amount, monthlySales };

  const initial = isReverse
    ? calculateReversePrice(activePlatform, amount, calcOpts)
    : calculateTakeHome(activePlatform, calcOpts);

  const initialGross = isReverse ? initial.requiredGross : initial.gross;
  const initialNet = isReverse ? initial.actualNet : initial.netAmount;
  const presets = isReverse ? [50, 100, 250, 500, 1000, 2500] : [10, 29, 49, 99, 299, 500];

  const hasIntl = Boolean(activePlatform.fees.intl);
  const hasFx = Boolean(activePlatform.fees.fx);
  const intlHint = hasIntl
    ? `Adds +${activePlatform.fees.intl.ratePct}% for cross-border / international cards on ${activePlatform.shortName}.`
    : `${activePlatform.shortName} does not add a separate international card surcharge.`;
  const fxHint = hasFx
    ? `Adds +${activePlatform.fees.fx.ratePct}% currency conversion spread on ${activePlatform.shortName}.`
    : `${activePlatform.shortName} does not add a separate FX surcharge in its base schedule.`;

  const optionsHtml = platforms
    .map(
      (p) =>
        `<option value="${escapeHtml(p.id)}"${p.id === activePlatform.id ? ' selected' : ''}>${escapeHtml(p.name)} (${escapeHtml(p.headlineFee)})</option>`
    )
    .join('');

  return `
    <div id="calculator-app" class="workbench" data-page="${escapeHtml(pageType)}" data-default-platform="${escapeHtml(activePlatform.id)}" data-mode="${isReverse ? 'reverse' : 'takehome'}" data-default-amount="${amount}" data-default-volume="${monthlySales}">
      <section class="controls-panel" aria-label="Calculator Inputs">
        <div class="mode-switch" role="group" aria-label="Calculation Mode">
          <button type="button" class="${isReverse ? '' : 'active'}" data-mode-btn="takehome" aria-pressed="${isReverse ? 'false' : 'true'}">Take-Home</button>
          <button type="button" class="${isReverse ? 'active' : ''}" data-mode-btn="reverse" aria-pressed="${isReverse ? 'true' : 'false'}">Reverse Pricing</button>
        </div>

        <div class="field">
          <label for="platform-select">
            <span>Platform</span>
            <span class="field-hint">9 schedules for 2026</span>
          </label>
          <select id="platform-select">${optionsHtml}</select>
        </div>

        <div class="field">
          <label for="amount-input">
            <span id="amount-label-text">${isReverse ? 'Target Net Take-Home (USD)' : 'Gross Sale Price (USD)'}</span>
            <span class="field-hint">Per order</span>
          </label>
          <div class="input-wrap">
            <span class="input-prefix">$</span>
            <input type="number" id="amount-input" class="has-prefix num" min="0" step="0.01" value="${amount}">
          </div>
          <div class="preset-row" aria-label="Quick price presets">
            ${presets
              .map(
                (val) =>
                  `<button type="button" class="preset-btn${val === amount ? ' active' : ''}" data-preset="${val}">${formatWholeUSD(val)}</button>`
              )
              .join('')}
          </div>
        </div>

        <div class="field">
          <label for="volume-input">
            <span>Monthly Sales Volume</span>
            <span class="field-hint">Scales monthly &amp; annual totals</span>
          </label>
          <input type="number" id="volume-input" class="num" min="1" step="1" value="${monthlySales}">
          <input type="range" id="volume-slider" min="1" max="500" step="1" value="${Math.min(500, monthlySales)}" aria-label="Monthly sales volume slider">
        </div>

        <div class="toggle-list">
          <label class="toggle-item${hasIntl ? '' : ' toggle-disabled'}" id="wrap-intl">
            <input type="checkbox" id="toggle-intl"${hasIntl ? '' : ' disabled'}>
            <span class="toggle-meta">
              <span class="toggle-title">International / Cross-Border Card</span>
              <span class="toggle-desc" id="hint-intl">${escapeHtml(intlHint)}</span>
            </span>
          </label>

          <label class="toggle-item${hasFx ? '' : ' toggle-disabled'}" id="wrap-fx">
            <input type="checkbox" id="toggle-fx"${hasFx ? '' : ' disabled'}>
            <span class="toggle-meta">
              <span class="toggle-title">Currency Conversion (FX)</span>
              <span class="toggle-desc" id="hint-fx">${escapeHtml(fxHint)}</span>
            </span>
          </label>

          <div id="platform-extras" class="extras-panel">${renderExtrasHtml([activePlatform])}</div>
        </div>
      </section>

      <section class="receipt" aria-label="Calculation Results">
        <div class="receipt-head">
          <span class="receipt-title" id="receipt-platform-name">${escapeHtml(activePlatform.name)} Settlement Estimate</span>
          <span class="receipt-meta" id="receipt-platform-meta">${escapeHtml(activePlatform.headlineFee)} &middot; ${activePlatform.isMoR ? 'Merchant of Record' : escapeHtml(activePlatform.category)}</span>
        </div>

        <div class="receipt-summary">
          <div>
            <div class="receipt-primary-label" id="kpi-primary-label">${isReverse ? 'Price to Charge' : 'Net Take-Home'}</div>
            <div class="receipt-figure" id="kpi-primary-val">${formatUSD(isReverse ? initialGross : initialNet)}</div>
            <div class="receipt-sub" id="kpi-primary-sub">${isReverse ? `Actual net kept: ${formatUSD(initialNet)}` : `Out of ${formatUSD(initialGross)} gross sale`}</div>
          </div>
        </div>

        <div class="ledger-kpis">
          <div class="ledger-kpi">
            <div class="ledger-kpi-label">Total Fees</div>
            <div class="ledger-kpi-val is-deduction" id="kpi-fee-val">${formatUSD(initial.totalFees)}</div>
            <div class="ledger-kpi-sub" id="kpi-fee-sub">${escapeHtml(activePlatform.shortName)} (${getPlatformModelLabel(activePlatform)})</div>
          </div>
          <div class="ledger-kpi">
            <div class="ledger-kpi-label">Effective Rate</div>
            <div class="ledger-kpi-val" id="kpi-rate-val">${formatPct(initial.effectiveRatePct)}</div>
            <div class="ledger-kpi-sub" id="kpi-rate-sub">${escapeHtml(activePlatform.headlineFee)}</div>
          </div>
          <div class="ledger-kpi">
            <div class="ledger-kpi-label">Schedule Basis</div>
            <div class="ledger-kpi-val">2026 USD</div>
            <div class="ledger-kpi-sub">Verified ${escapeHtml(activePlatform.verifiedDate || 'Dec 2026')}</div>
          </div>
        </div>

        <div class="split-bar" id="split-bar-wrap">${renderSplitBarHtml(initial, activePlatform)}</div>

        <table class="receipt-lines">
          <thead>
            <tr>
              <th>Itemized Line</th>
              <th class="num">Rate</th>
              <th class="num">Amount</th>
            </tr>
          </thead>
          <tbody id="breakdown-tbody">${renderBreakdownRowsHtml(initial, isReverse ? 'reverse' : 'takehome')}</tbody>
        </table>

        <div class="receipt-totals">
          <div>
            <div class="receipt-total-label">Projected Monthly Net</div>
            <div class="receipt-total-val" id="metric-monthly-net">${formatUSD(initial.monthlyNet)}</div>
            <div class="receipt-total-sub" id="metric-monthly-sub">${monthlySales.toLocaleString('en-US')} sales / month</div>
          </div>
          <div>
            <div class="receipt-total-label">Projected Annual Fees</div>
            <div class="receipt-total-val is-deduction" id="metric-annual-fees">${formatUSD(initial.annualFees)}</div>
            <div class="receipt-total-sub" id="metric-annual-sub">${(monthlySales * 12).toLocaleString('en-US')} sales / year</div>
          </div>
        </div>

        ${renderRoundingHintsHtml(activePlatform, amount, calcOpts, isReverse)}
        ${renderFormulaProofHtml('formula-proof', 'Show step-by-step math & official rate source', activePlatform, calcOpts, initial, isReverse ? 'reverse' : 'takehome')}
        ${renderGotchasHtml(activePlatform)}
        ${renderDynamicKitCtaHtml(config, computeSingleKitCtaData(platforms, activePlatform, initial, calcOpts, isReverse ? 'reverse' : 'takehome'))}
      </section>
    </div>
  `;
}

function renderLayout({
  config,
  data,
  basePath,
  assets,
  inlineBrandSvg,
  routePath,
  pageType,
  bodyAttrs = '',
  title,
  description,
  jsonLdGraph,
  contentHtml
}) {
  const canonical = canonicalUrl(config.baseUrl, routePath);
  const cleanClient = config.adsenseClientId ? config.adsenseClientId.trim() : '';
  const adsenseHead = cleanClient
    ? `<meta name="google-adsense-account" content="${escapeHtml(cleanClient)}">\n  <script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${escapeHtml(cleanClient)}" crossorigin="anonymous"></script>`
    : '';

  const allPlatformFooterLinks = data.platforms
    .map(
      (p) =>
        `<li><a href="${basePath}calculators/${p.id}-fee-calculator/">${escapeHtml(p.name)} (${escapeHtml(p.headlineFee)})</a></li>`
    )
    .join('');

  const keyCompareSlugs = [
    'lemon-squeezy-vs-paddle',
    'lemon-squeezy-vs-polar',
    'stripe-vs-paddle',
    'stripe-vs-paypal',
    'gumroad-vs-paddle',
    'stripe-vs-upwork'
  ];
  const compareBySlug = new Map(data.comparisons.map((c) => [c.slug, c]));
  const compareFooterLinks = keyCompareSlugs
    .map((slug) => compareBySlug.get(slug))
    .filter(Boolean)
    .map((c) => {
      const label = c.title.replace(/\s+Fees.*$/, '');
      return `<li><a href="${basePath}compare/${c.slug}/">${escapeHtml(label)}</a></li>`;
    })
    .join('');

  const reverseFooterLinks = (data.reverseTargets || [])
    .filter((t) => !t.focusPlatform && [100, 500, 1000].includes(t.targetNet))
    .map(
      (t) =>
        `<li><a href="${basePath}reverse-pricing/${t.slug}/">Reverse price: ${formatWholeUSD(t.targetNet)} net</a></li>`
    )
    .join('');

  const calcNavCurrent = pageType === 'home' || pageType === 'platform' ? ' aria-current="page"' : '';
  const compareNavCurrent = pageType === 'compare' ? ' aria-current="page"' : '';
  const reverseNavCurrent = pageType === 'reverse' ? ' aria-current="page"' : '';
  const aboutNavCurrent = pageType === 'about' ? ' aria-current="page"' : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(description)}">
  <link rel="canonical" href="${escapeHtml(canonical)}">
  <link rel="icon" type="image/svg+xml" href="${basePath}favicon.svg">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="${escapeHtml(config.siteName)}">
  <meta property="og:title" content="${escapeHtml(title)}">
  <meta property="og:description" content="${escapeHtml(description)}">
  <meta property="og:url" content="${escapeHtml(canonical)}">
  <meta name="twitter:card" content="summary">
  <meta name="twitter:title" content="${escapeHtml(title)}">
  <meta name="twitter:description" content="${escapeHtml(description)}">
  <link rel="stylesheet" href="${basePath}assets/${assets.cssFile}">
  <script>(function(){try{var s=localStorage.getItem('takehomecalc-theme'),d=s?s==='dark':window.matchMedia&&window.matchMedia('(prefers-color-scheme:dark)').matches;document.documentElement.dataset.theme=d?'dark':'light';}catch(e){}})();</script>
  ${adsenseHead}
  <script type="application/ld+json">${safeJsonLd(jsonLdGraph)}</script>
</head>
<body data-page="${escapeHtml(pageType)}" ${bodyAttrs}>
  <header class="site-header">
    <div class="container header-inner">
      <a class="brand" href="${basePath}">
        <span class="brand-mark" aria-hidden="true">${inlineBrandSvg}</span>
        <span>${escapeHtml(config.siteName)}</span>
      </a>
      <nav class="site-nav" aria-label="Primary">
        <a href="${basePath}"${calcNavCurrent}>Calculators</a>
        <a href="${basePath}compare/stripe-vs-paddle/"${compareNavCurrent}>Comparisons</a>
        <a href="${basePath}reverse-pricing/take-home-100/"${reverseNavCurrent}>Reverse Pricing</a>
        <a href="${basePath}about/"${aboutNavCurrent}>About</a>
        <a href="${pageType === 'about' || pageType === 'privacy' ? `${basePath}#pricing-kit` : '#pricing-kit'}" class="nav-kit-link">Pricing Kit ($7)</a>
        <button type="button" id="theme-toggle" class="theme-btn" aria-label="Switch to dark theme" aria-pressed="false">${MOON_ICON}<span>Dark</span></button>
      </nav>
    </div>
  </header>

  <main class="container">
    ${contentHtml}
  </main>

  <footer class="site-footer">
    <div class="container">
      <div class="footer-grid">
        <div class="footer-col">
          <a class="brand" href="${basePath}" style="margin-bottom:10px">
            <span class="brand-mark" aria-hidden="true">${inlineBrandSvg}</span>
            <span>${escapeHtml(config.siteName)}</span>
          </a>
          <p>
            Static 2026 platform fee, Merchant of Record, and reverse-pricing reference. All calculations run locally in your browser.
          </p>
          <ul style="margin-top:12px">
            <li><a href="${basePath}about/">Methodology &amp; Sources</a></li>
            <li><a href="${basePath}privacy/">Privacy Policy</a></li>
          </ul>
        </div>
        <div class="footer-col">
          <h3>Platform Calculators</h3>
          <ul>${allPlatformFooterLinks}</ul>
        </div>
        <div class="footer-col">
          <h3>Comparisons &amp; Reverse Pricing</h3>
          <ul>
            ${compareFooterLinks}
            ${reverseFooterLinks}
          </ul>
        </div>
      </div>
      <div class="footer-bottom">
        <span>&copy; ${data.year} ${escapeHtml(config.siteName)}. Schedules verified ${escapeHtml(formatVerifiedMonth(data.lastUpdated))}.</span>
        <span>Planning estimates based on published USD rates; confirm contract pricing directly with each provider.</span>
      </div>
    </div>
  </footer>

  <script src="${basePath}assets/${assets.jsFile}" defer></script>
</body>
</html>
`;
}

function buildWebAppSchema(config, url, name, description) {
  return {
    '@type': 'WebApplication',
    name,
    url,
    description,
    applicationCategory: 'FinanceApplication',
    operatingSystem: 'Any',
    offers: {
      '@type': 'Offer',
      price: '0',
      priceCurrency: 'USD'
    },
    publisher: {
      '@type': 'Organization',
      name: config.siteName,
      url: canonicalUrl(config.baseUrl, '')
    }
  };
}

function buildWebPageSchema(config, url, name, description) {
  return {
    '@type': 'WebPage',
    name,
    url,
    description,
    isPartOf: {
      '@type': 'WebSite',
      name: config.siteName,
      url: canonicalUrl(config.baseUrl, '')
    }
  };
}

function buildBreadcrumbSchema(config, items) {
  return {
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: item.name,
      item: canonicalUrl(config.baseUrl, item.route)
    }))
  };
}

function buildFaqSchema(faqs) {
  return {
    '@type': 'FAQPage',
    mainEntity: faqs.map((faq) => ({
      '@type': 'Question',
      name: faq.q,
      acceptedAnswer: {
        '@type': 'Answer',
        text: faq.a
      }
    }))
  };
}

async function writeHtmlPage(relHtmlPath, html) {
  const fullPath = path.join(DIST_DIR, relHtmlPath);
  await fs.mkdir(path.dirname(fullPath), { recursive: true });
  await fs.writeFile(fullPath, html, 'utf8');
}

async function buildProductionAssets(basePath, data, config) {
  const runtimePlatforms = data.platforms.map((p) => ({
    id: p.id,
    name: p.name,
    shortName: p.shortName,
    category: p.category,
    isMoR: p.isMoR,
    headlineFee: p.headlineFee,
    defaultPrice: p.defaultPrice,
    fees: p.fees,
    sourceUrl: p.sourceUrl,
    sourceLabel: p.sourceLabel,
    verifiedDate: p.verifiedDate,
    gotchas: p.gotchas,
    sunsetNotice: p.sunsetNotice
  }));

  const runtimeModuleCode = `export const basePath = ${JSON.stringify(basePath)};\nexport const productUrl = ${JSON.stringify((config.productUrl || '').trim())};\nexport const platforms = ${JSON.stringify(runtimePlatforms)};\n`;

  const jsResult = await esbuild.build({
    entryPoints: [path.join(__dirname, 'src/app.js')],
    bundle: true,
    format: 'iife',
    minify: true,
    legalComments: 'none',
    target: ['es2020'],
    write: false,
    plugins: [
      {
        name: 'takehomecalc-runtime',
        setup(build) {
          build.onResolve({ filter: /^takehomecalc:runtime$/ }, () => ({
            path: 'takehomecalc:runtime',
            namespace: 'takehomecalc-virtual'
          }));
          build.onLoad({ filter: /.*/, namespace: 'takehomecalc-virtual' }, () => ({
            contents: runtimeModuleCode,
            loader: 'js'
          }));
        }
      }
    ]
  });

  const jsOutput = jsResult.outputFiles[0].text;
  const jsHash = shortHash(jsOutput);
  const jsFile = `app.${jsHash}.js`;
  await fs.writeFile(path.join(ASSETS_DIR, jsFile), jsOutput, 'utf8');

  const rawCss = await fs.readFile(path.join(__dirname, 'src/styles.css'), 'utf8');
  const cssResult = await esbuild.transform(rawCss, {
    loader: 'css',
    minify: true,
    legalComments: 'none'
  });
  const cssHash = shortHash(cssResult.code);
  const cssFile = `styles.${cssHash}.css`;
  await fs.writeFile(path.join(ASSETS_DIR, cssFile), cssResult.code, 'utf8');

  await fs.mkdir(FONTS_DIR, { recursive: true });
  for (const relFont of FONT_FILES) {
    const srcFont = path.join(__dirname, 'node_modules/@fontsource', relFont);
    const dstFont = path.join(FONTS_DIR, path.basename(relFont));
    await fs.copyFile(srcFont, dstFont);
  }

  const faviconPath = path.join(__dirname, 'src/favicon.svg');
  await fs.copyFile(faviconPath, path.join(DIST_DIR, 'favicon.svg'));
  const rawFavicon = await fs.readFile(faviconPath, 'utf8');
  const inlineBrandSvg = rawFavicon.trim();

  return {
    jsFile,
    cssFile,
    jsBytes: Buffer.byteLength(jsOutput, 'utf8'),
    cssBytes: Buffer.byteLength(cssResult.code, 'utf8'),
    inlineBrandSvg
  };
}

async function main() {
  const rawConfig = JSON.parse(await fs.readFile(path.join(__dirname, 'config.json'), 'utf8'));
  const config = {
    ...rawConfig,
    baseUrl: (process.env.SITE_BASE_URL || rawConfig.baseUrl || 'https://ali99.top').replace(
      /\/+$/,
      ''
    )
  };
  const basePath = computeBasePath(config.baseUrl);
  const data = JSON.parse(await fs.readFile(path.join(__dirname, 'data/platforms.json'), 'utf8'));
  const verifiedLabel = formatVerifiedMonth(data.lastUpdated);
  const byId = new Map(data.platforms.map((p) => [p.id, p]));
  const lemonPlatform = byId.get('lemonsqueezy');

  await fs.rm(DIST_DIR, { recursive: true, force: true });
  await fs.mkdir(ASSETS_DIR, { recursive: true });

  const assets = await buildProductionAssets(basePath, data, config);
  const generatedRoutes = [];

  /* 1. Home Page */
  {
    const relPath = 'index.html';
    const route = '';
    const title = 'TakeHomeCalc: 2026 Platform Fee & Reverse-Pricing Calculator';
    const description =
      'Calculate exact net take-home revenue and required list prices across Stripe, PayPal, Gumroad, Paddle, Polar.sh, Lemon Squeezy, Etsy, Upwork, and Fiverr for 2026.';
    const homeFaqs = [
      {
        q: 'Which payment platform has the lowest base fee in 2026?',
        a: 'Stripe has the lowest US domestic card rate at 2.9% + $0.30, though you remain responsible for sales tax and VAT filings. Among Merchant of Record platforms that handle global tax compliance, Polar.sh starts at 4.0% + $0.40 domestically and Paddle charges an all-inclusive 5.0% + $0.50.'
      },
      {
        q: 'How does Reverse Pricing Mode calculate the required list price?',
        a: 'Reverse Pricing Mode starts from your target net payout and solves (targetNet + fixedFees) / (1 - percentageRate), then verifies cent-by-cent forward rounding so your actual net lands on or within $0.01 to $0.02 of your target.'
      },
      {
        q: 'What separates a Payment Processor from a Merchant of Record (MoR)?',
        a: 'A payment processor like Stripe or PayPal moves funds while leaving VAT, GST, and US sales tax registration and remittance on your business. A Merchant of Record like Paddle, Polar.sh, or Gumroad acts as the legal reseller and files those taxes.'
      },
      {
        q: 'Why is Lemon Squeezy marked as sunsetting in 2027?',
        a: 'Lemon Squeezy is closed to new signups and scheduled to wind down on March 31, 2027. Existing sellers can use the side-by-side comparison calculators to model annual fee differences when moving to Paddle, Polar.sh, or Stripe.'
      }
    ];

    const platformDirectory = data.platforms
      .map(
        (p) =>
          `<li><a href="${basePath}calculators/${p.id}-fee-calculator/"><span>${escapeHtml(p.name)}</span><span class="directory-meta">${escapeHtml(p.headlineFee)}</span></a></li>`
      )
      .join('');

    const compareDirectory = data.comparisons
      .map((c) => {
        const pA = byId.get(c.a);
        const pB = byId.get(c.b);
        return `<li><a href="${basePath}compare/${c.slug}/"><span>${escapeHtml(pA.shortName)} vs ${escapeHtml(pB.shortName)}</span><span class="directory-meta">${escapeHtml(getPlatformModelShortLabel(pA))}/${escapeHtml(getPlatformModelShortLabel(pB))}</span></a></li>`;
      })
      .join('');

    const reverseDirectory = (data.reverseTargets || [])
      .map((rt) => {
        const targetLabel = formatWholeUSD(rt.targetNet);
        if (rt.focusPlatform) {
          const fp = byId.get(rt.focusPlatform);
          const rev = calculateReversePrice(fp, rt.targetNet, { monthlySales: rt.defaultVolume });
          return `<li><a href="${basePath}reverse-pricing/${rt.slug}/"><span>${escapeHtml(fp.shortName)} to net ${targetLabel}</span><span class="directory-meta">${formatUSD(rev.requiredGross)}</span></a></li>`;
        }
        const ranked = comparePlatforms(data.platforms, { targetNet: rt.targetNet }, 'reverse');
        return `<li><a href="${basePath}reverse-pricing/${rt.slug}/"><span>Take home ${targetLabel}</span><span class="directory-meta">from ${formatUSD(ranked[0].result.requiredGross)}</span></a></li>`;
      })
      .join('');

    const contentHtml = `
      <section class="page-head">
        <h1>2026 Platform Fee &amp; Reverse-Pricing Ledger</h1>
        <p>Check exact net take-home, international FX surcharges, and required list prices across 9 payment processors, Merchants of Record, and marketplaces.</p>
        <div class="page-meta">
          <span>9 platforms</span>
          <span>Verified ${escapeHtml(verifiedLabel)}</span>
          <span>Client-side math</span>
        </div>
      </section>

      ${renderSingleCalculatorWidget(data.platforms, byId.get('stripe'), 'home', {}, config)}
      ${renderSunsetNotice(basePath, lemonPlatform)}
      ${renderAdSlot(config)}
      ${renderComparisonTableBlock(basePath, config, data.platforms, true)}

      <section class="section" id="reverse-pricing">
        <div class="section-head">
          <div>
            <h2>Reference directory</h2>
            <p>Direct links to all 9 platform schedules, ${data.comparisons.length} head-to-head comparisons, and ${(data.reverseTargets || []).length} reverse-pricing targets.</p>
          </div>
        </div>
        <div class="directory-grid">
          <div class="directory-group">
            <h3>Platform Calculators (${data.platforms.length})</h3>
            <ul class="directory-list">${platformDirectory}</ul>
          </div>
          <div class="directory-group">
            <h3>Head-to-Head Comparisons (${data.comparisons.length})</h3>
            <ul class="directory-list">${compareDirectory}</ul>
          </div>
          <div class="directory-group">
            <h3>Reverse-Pricing Targets (${(data.reverseTargets || []).length})</h3>
            <ul class="directory-list">${reverseDirectory}</ul>
          </div>
        </div>
      </section>

      ${renderAffiliateSection(config)}
      ${renderFaqs(homeFaqs)}
    `;

    const html = renderLayout({
      config,
      data,
      basePath,
      assets,
      inlineBrandSvg: assets.inlineBrandSvg,
      routePath: route,
      pageType: 'home',
      bodyAttrs: 'data-platform="stripe"',
      title,
      description,
      jsonLdGraph: {
        '@context': 'https://schema.org',
        '@graph': [
          buildWebAppSchema(config, canonicalUrl(config.baseUrl, route), title, description),
          buildFaqSchema(homeFaqs)
        ]
      },
      contentHtml
    });

    await writeHtmlPage(relPath, html);
    generatedRoutes.push(route);
  }

  /* 2. 9 Single-Platform Pages */
  for (const platform of data.platforms) {
    const route = `calculators/${platform.id}-fee-calculator`;
    const relPath = `${route}/index.html`;
    const title = `${platform.name} Fee Calculator (2026): Net Take-Home & Reverse Pricing | ${config.siteName}`;
    const description = `2026 ${platform.name} fee calculator (${platform.headlineFee}). Compute itemized fees, international surcharges, reverse pricing, and annual differences against 8 alternatives.`;

    const relatedComparisons = data.comparisons.filter((c) => c.a === platform.id || c.b === platform.id);
    const relatedTargets = [
      ...(data.reverseTargets || []).filter((rt) => rt.focusPlatform === platform.id),
      ...(data.reverseTargets || []).filter((rt) => !rt.focusPlatform && [100, 500, 1000, 5000].includes(rt.targetNet))
    ].slice(0, 6);

    const feeRulesRows = [
      ...(platform.fees.base || []).map((b) => ({
        name: b.label,
        rate: `${b.ratePct}%`,
        fixed: `$${b.fixed.toFixed(2)}`,
        when: 'Standard transaction'
      })),
      ...(platform.fees.intl
        ? [
            {
              name: platform.fees.intl.label,
              rate: `+${platform.fees.intl.ratePct}%`,
              fixed: `$${platform.fees.intl.fixed.toFixed(2)}`,
              when: 'Optional: International / cross-border card'
            }
          ]
        : []),
      ...(platform.fees.fx
        ? [
            {
              name: platform.fees.fx.label,
              rate: `+${platform.fees.fx.ratePct}%`,
              fixed: `$${platform.fees.fx.fixed.toFixed(2)}`,
              when: 'Optional: Currency conversion'
            }
          ]
        : []),
      ...(platform.fees.extras || []).flatMap((ex) => {
        if (ex.type === 'checkbox') {
          return [
            {
              name: ex.label,
              rate: ex.replacesBase ? `${ex.ratePct}% flat` : `+${ex.ratePct}%`,
              fixed: `$${(ex.fixed || 0).toFixed(2)}`,
              when: ex.description
            }
          ];
        }
        return (ex.options || [])
          .filter((o) => o.ratePct > 0 || o.fixed > 0)
          .map((o) => ({
            name: o.label,
            rate: `+${o.ratePct}%`,
            fixed: `$${(o.fixed || 0).toFixed(2)}`,
            when: ex.description
          }));
      })
    ];

    const relatedGridItems = [];
    if (relatedComparisons.length) {
      relatedGridItems.push(`
        <div class="directory-group">
          <h3>Compare ${escapeHtml(platform.name)}</h3>
          <ul class="directory-list">
            ${relatedComparisons
              .map((c) => {
                const pA = byId.get(c.a);
                const pB = byId.get(c.b);
                return `<li><a href="${basePath}compare/${c.slug}/"><span>${escapeHtml(pA.shortName)} vs ${escapeHtml(pB.shortName)}</span><span class="directory-meta">${escapeHtml(getPlatformModelShortLabel(pA))}/${escapeHtml(getPlatformModelShortLabel(pB))}</span></a></li>`;
              })
              .join('')}
          </ul>
        </div>
      `);
    }
    if (relatedTargets.length) {
      relatedGridItems.push(`
        <div class="directory-group">
          <h3>Reverse-Pricing Targets</h3>
          <ul class="directory-list">
            ${relatedTargets
              .map((rt) => {
                const rev = calculateReversePrice(platform, rt.targetNet, { monthlySales: rt.defaultVolume });
                const label = formatWholeUSD(rt.targetNet);
                return `<li><a href="${basePath}reverse-pricing/${rt.slug}/"><span>${rt.focusPlatform ? `${escapeHtml(platform.shortName)} net ${label}` : `Take home ${label}`}</span><span class="directory-meta">${formatUSD(rev.requiredGross)}</span></a></li>`;
              })
              .join('')}
          </ul>
        </div>
      `);
    }
    relatedGridItems.push(`
      <div class="directory-group">
        <h3>Other 2026 Calculators</h3>
        <ul class="directory-list">
          ${data.platforms
            .filter((p) => p.id !== platform.id)
            .slice(0, 6)
            .map(
              (p) =>
                `<li><a href="${basePath}calculators/${p.id}-fee-calculator/"><span>${escapeHtml(p.name)}</span><span class="directory-meta">${escapeHtml(p.headlineFee)}</span></a></li>`
            )
            .join('')}
        </ul>
      </div>
    `);

    const contentHtml = `
      <section class="page-head">
        <nav class="breadcrumb" aria-label="Breadcrumb">
          <a href="${basePath}">Home</a>
          <span>/</span>
          <span>${escapeHtml(platform.name)} Fee Calculator</span>
        </nav>
        <h1>${escapeHtml(platform.name)} Fee Calculator (2026)</h1>
        <p>${escapeHtml(platform.summary)}</p>
        <div class="page-meta">
          <span>${escapeHtml(platform.headlineFee)}</span>
          <span>${platform.isMoR ? 'Merchant of Record' : escapeHtml(platform.category)}</span>
          <span>Verified ${escapeHtml(platform.verifiedDate || verifiedLabel)}</span>
          ${platform.sourceUrl ? `<span><a href="${escapeHtml(platform.sourceUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(platform.sourceLabel || 'Official pricing')}</a></span>` : ''}
        </div>
      </section>

      ${renderSingleCalculatorWidget(data.platforms, platform, 'platform', {}, config)}
      ${platform.sunsetNotice ? renderSunsetNotice(basePath, platform) : ''}
      ${renderAdSlot(config)}

      <section class="section">
        <div class="section-head">
          <div>
            <h2>${escapeHtml(platform.name)} 2026 fee schedule</h2>
            <p>Base processing rates and optional surcharges modeled in this calculator.</p>
          </div>
        </div>
        <div class="table-wrap">
          <table class="ledger-table">
            <thead>
              <tr>
                <th>Fee Component</th>
                <th class="num">Percentage</th>
                <th class="num">Fixed Fee</th>
                <th>When Applied</th>
              </tr>
            </thead>
            <tbody>
              ${feeRulesRows
                .map(
                  (r) => `
                <tr>
                  <td><strong>${escapeHtml(r.name)}</strong></td>
                  <td class="num">${escapeHtml(r.rate)}</td>
                  <td class="num">${escapeHtml(r.fixed)}</td>
                  <td style="white-space:normal;color:var(--ink-secondary)">${escapeHtml(r.when)}</td>
                </tr>
              `
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </section>

      <section class="section pros-cons">
        <div class="pros-col">
          <h3>Where ${escapeHtml(platform.name)} fits well</h3>
          <ul>
            ${platform.pros.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}
          </ul>
        </div>
        <div class="cons-col">
          <h3>Fee trade-offs to watch</h3>
          <ul>
            ${platform.cons.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}
          </ul>
        </div>
      </section>

      ${renderComparisonTableBlock(basePath, config, data.platforms, true, {
        mode: 'takehome',
        amount: platform.defaultPrice,
        monthlySales: 50,
        baselinePlatformId: platform.id
      })}

      <section class="section">
        <div class="section-head">
          <div>
            <h2>Related comparisons and reverse-pricing guides</h2>
            <p>Check side-by-side annual deltas or solve required prices for specific net targets.</p>
          </div>
        </div>
        <div class="directory-grid">${relatedGridItems.join('')}</div>
      </section>

      ${renderAffiliateSection(config)}
      ${renderFaqs(platform.faqs)}
    `;

    const html = renderLayout({
      config,
      data,
      basePath,
      assets,
      inlineBrandSvg: assets.inlineBrandSvg,
      routePath: route,
      pageType: 'platform',
      bodyAttrs: `data-platform="${escapeHtml(platform.id)}"`,
      title,
      description,
      jsonLdGraph: {
        '@context': 'https://schema.org',
        '@graph': [
          buildWebAppSchema(config, canonicalUrl(config.baseUrl, route), title, description),
          buildFaqSchema(platform.faqs)
        ]
      },
      contentHtml
    });

    await writeHtmlPage(relPath, html);
    generatedRoutes.push(route);
  }

  /* 3. 18 Comparison Pages */
  for (const cmp of data.comparisons) {
    const platA = byId.get(cmp.a);
    const platB = byId.get(cmp.b);
    const route = `compare/${cmp.slug}`;
    const relPath = `${route}/index.html`;
    const title = `${cmp.title} | ${config.siteName}`;
    const description = cmp.metaDescription;

    const initOpts = { gross: cmp.defaultPrice, monthlySales: cmp.defaultVolume };
    const initA = calculateTakeHome(platA, initOpts);
    const initB = calculateTakeHome(platB, initOpts);
    const initDiff = Math.abs(initA.annualFees - initB.annualFees);
    const perSaleDiff = Math.abs(initA.totalFees - initB.totalFees);
    const aWins = initA.annualFees < initB.annualFees && initDiff >= 0.01;
    const bWins = initB.annualFees < initA.annualFees && initDiff >= 0.01;
    const initWinner = aWins ? platA : platB;
    const initLoser = aWins ? platB : platA;

    const be = computeBreakeven(platA, platB, initOpts);
    const beTag = be.hasCrossover ? `Crossover ${formatUSD(be.crossoverPrice)}` : 'No crossover';
    const hasLemon = platA.id === 'lemonsqueezy' || platB.id === 'lemonsqueezy';

    const renderCompareCard = (slot, p, res, isBetter) => `
      <article id="compare-card-${slot}" class="compare-card${isBetter ? ' is-better' : ''}">
        <div class="compare-card-head">
          <div>
            <h3>${escapeHtml(p.name)}</h3>
            <div class="receipt-meta">${escapeHtml(p.headlineFee)}</div>
          </div>
          <div style="display:flex;gap:6px;align-items:center">
            ${renderModelBadge(p)}
            <a class="btn btn-sm" href="${basePath}calculators/${p.id}-fee-calculator/">Full calculator</a>
          </div>
        </div>

        <div class="ledger-kpis">
          <div class="ledger-kpi">
            <div class="ledger-kpi-label" id="cmp-${slot}-primary-label">Net Take-Home</div>
            <div class="ledger-kpi-val is-accent" id="cmp-${slot}-primary-val">${formatUSD(res.netAmount)}</div>
          </div>
          <div class="ledger-kpi">
            <div class="ledger-kpi-label">Total Fees</div>
            <div class="ledger-kpi-val is-deduction" id="cmp-${slot}-fee-val">${formatUSD(res.totalFees)}</div>
          </div>
          <div class="ledger-kpi">
            <div class="ledger-kpi-label">Effective %</div>
            <div class="ledger-kpi-val" id="cmp-${slot}-rate-val">${formatPct(res.effectiveRatePct)}</div>
          </div>
        </div>

        <div class="receipt-totals">
          <div>
            <div class="receipt-total-label">Monthly Net</div>
            <div class="receipt-total-val" id="cmp-${slot}-monthly-val">${formatUSD(res.monthlyNet)}</div>
          </div>
          <div>
            <div class="receipt-total-label">Annual Fees</div>
            <div class="receipt-total-val is-deduction" id="cmp-${slot}-annual-val">${formatUSD(res.annualFees)}</div>
          </div>
        </div>

        <div class="split-bar" id="cmp-${slot}-bar">${renderSplitBarHtml(res, p)}</div>

        <table class="receipt-lines">
          <thead>
            <tr>
              <th>Itemized Line</th>
              <th class="num">Rate</th>
              <th class="num">Amount</th>
            </tr>
          </thead>
          <tbody id="cmp-${slot}-tbody">${renderBreakdownRowsHtml(res, 'takehome')}</tbody>
        </table>

        ${renderFormulaProofHtml(`cmp-${slot}-formula`, `Show ${p.shortName} formula & source`, p, initOpts, res, 'takehome')}
      </article>
    `;

    const diffRows = [
      ['Net take-home per sale', formatUSD(initA.netAmount), formatUSD(initB.netAmount), formatUSD(Math.abs(initA.netAmount - initB.netAmount))],
      ['Total fee per sale', formatUSD(initA.totalFees), formatUSD(initB.totalFees), formatUSD(Math.abs(initA.totalFees - initB.totalFees))],
      ['Effective fee rate', formatPct(initA.effectiveRatePct), formatPct(initB.effectiveRatePct), `${Math.abs(initA.effectiveRatePct - initB.effectiveRatePct).toFixed(2)} pp`],
      ['Monthly net revenue', formatUSD(initA.monthlyNet), formatUSD(initB.monthlyNet), formatUSD(Math.abs(initA.monthlyNet - initB.monthlyNet))],
      ['Annual platform fees', formatUSD(initA.annualFees), formatUSD(initB.annualFees), `${formatUSD(Math.abs(initA.annualFees - initB.annualFees))}/yr`]
    ];

    const verdictTitle =
      initDiff < 0.01
        ? `${platA.name} and ${platB.name} tie on fees`
        : `${initWinner.name} saves ${formatUSD(initDiff)}/year over ${initLoser.name}`;
    const verdictSub =
      initDiff < 0.01
        ? `Both charge ${formatUSD(initA.totalFees)} per order under these settings.`
        : `${formatUSD(perSaleDiff)} lower fees per sale across ${cmp.defaultVolume.toLocaleString('en-US')} monthly orders (${(cmp.defaultVolume * 12).toLocaleString('en-US')}/yr).`;
    const verdictBadge = initDiff < 0.01 ? '$0.00/yr diff' : `Save ${formatUSD(initDiff)}/yr`;

    const otherComparisons = data.comparisons.filter((c) => c.slug !== cmp.slug);
    const reverseGuides = (data.reverseTargets || []).filter(
      (rt) => !rt.focusPlatform && [100, 500, 1000, 2500].includes(rt.targetNet)
    );

    const contentHtml = `
      <section class="page-head">
        <nav class="breadcrumb" aria-label="Breadcrumb">
          <a href="${basePath}">Home</a>
          <span>/</span>
          <span>Compare</span>
          <span>/</span>
          <span>${escapeHtml(platA.name)} vs ${escapeHtml(platB.name)}</span>
        </nav>
        <h1>${escapeHtml(platA.name)} vs ${escapeHtml(platB.name)} Fees (2026)</h1>
        <p>${escapeHtml(cmp.verdict)}</p>
        <div class="page-meta">
          <span>${escapeHtml(platA.shortName)}: ${escapeHtml(platA.headlineFee)}</span>
          <span>${escapeHtml(platB.shortName)}: ${escapeHtml(platB.headlineFee)}</span>
          <span>Verified ${escapeHtml(verifiedLabel)}</span>
        </div>
      </section>

      <div id="compare-app" data-platform-a="${escapeHtml(platA.id)}" data-platform-b="${escapeHtml(platB.id)}" data-default-amount="${cmp.defaultPrice}" data-default-volume="${cmp.defaultVolume}">
        <section class="compare-bar" aria-label="Comparison Scenario Controls">
          <div class="compare-controls">
            <div>
              <div class="mode-switch" role="group" aria-label="Calculation Mode">
                <button type="button" class="active" data-mode-btn="takehome" aria-pressed="true">Take-Home</button>
                <button type="button" data-mode-btn="reverse" aria-pressed="false">Reverse Pricing</button>
              </div>
              <div class="field">
                <label for="amount-input">
                  <span id="amount-label-text">Gross Sale Price (USD)</span>
                  <span class="field-hint">Applied to both</span>
                </label>
                <div class="input-wrap">
                  <span class="input-prefix">$</span>
                  <input type="number" id="amount-input" class="has-prefix num" min="0" step="0.01" value="${cmp.defaultPrice}">
                </div>
                <div class="preset-row">
                  ${[15, 29, 49, 99, 299, 500]
                    .map(
                      (val) =>
                        `<button type="button" class="preset-btn${val === cmp.defaultPrice ? ' active' : ''}" data-preset="${val}">$${val}</button>`
                    )
                    .join('')}
                </div>
              </div>
            </div>

            <div>
              <div class="field">
                <label for="volume-input">
                  <span>Monthly Sales Volume</span>
                  <span class="field-hint">Annual fee projection</span>
                </label>
                <input type="number" id="volume-input" class="num" min="1" step="1" value="${cmp.defaultVolume}">
                <input type="range" id="volume-slider" min="1" max="500" step="1" value="${Math.min(500, cmp.defaultVolume)}" aria-label="Monthly sales volume slider">
              </div>
            </div>

            <div>
              <div class="toggle-list" style="margin-top:0;padding-top:0;border-top:0">
                <label class="toggle-item">
                  <input type="checkbox" id="toggle-intl">
                  <span class="toggle-meta">
                    <span class="toggle-title">International / Cross-Border Card</span>
                    <span class="toggle-desc">Applies cross-border surcharge where charged.</span>
                  </span>
                </label>
                <label class="toggle-item">
                  <input type="checkbox" id="toggle-fx">
                  <span class="toggle-meta">
                    <span class="toggle-title">Currency Conversion (FX)</span>
                    <span class="toggle-desc">Applies FX spread where charged.</span>
                  </span>
                </label>
                <div id="compare-extras" class="extras-panel">${renderExtrasHtml([platA, platB])}</div>
              </div>
            </div>
          </div>
        </section>

        <div id="breakeven-bar" class="breakeven-bar">
          <span class="breakeven-text">${escapeHtml(be.summary)}</span>
          <span class="breakeven-tag">${escapeHtml(beTag)}</span>
        </div>

        <div class="compare-verdict" role="status" aria-live="polite">
          <div>
            <div class="compare-verdict-title" id="compare-summary-title">${escapeHtml(verdictTitle)}</div>
            <div class="compare-verdict-sub" id="compare-summary-sub">${escapeHtml(verdictSub)}</div>
          </div>
          <span class="badge badge-mor num" style="font-size:0.86rem;padding:5px 10px" id="compare-summary-badge">${escapeHtml(verdictBadge)}</span>
        </div>

        <div class="compare-grid">
          ${renderCompareCard('a', platA, initA, aWins)}
          ${renderCompareCard('b', platB, initB, bWins)}
        </div>

        <div class="table-wrap" style="margin-bottom:24px">
          <table class="diff-table">
            <thead>
              <tr>
                <th>Side-by-Side Metric</th>
                <th class="num">${escapeHtml(platA.shortName)}</th>
                <th class="num">${escapeHtml(platB.shortName)}</th>
                <th class="num">Difference</th>
              </tr>
            </thead>
            <tbody id="diff-tbody">
              ${diffRows
                .map(
                  ([label, a, b, diff]) =>
                    `<tr><td>${escapeHtml(label)}</td><td class="num">${a}</td><td class="num">${b}</td><td class="num">${diff}</td></tr>`
                )
                .join('')}
            </tbody>
          </table>
        </div>
        ${renderDynamicKitCtaHtml(config, computeCompareKitCtaData(platA, platB, initA, initB, cmp.defaultPrice, cmp.defaultVolume))}
      </div>

      ${hasLemon ? renderSunsetNotice(basePath, lemonPlatform) : ''}
      ${renderAdSlot(config)}
      ${renderComparisonTableBlock(basePath, config, data.platforms, false, {
        mode: 'takehome',
        amount: cmp.defaultPrice,
        monthlySales: cmp.defaultVolume,
        baselinePlatformId: platA.id
      })}

      <section class="section">
        <div class="section-head">
          <div>
            <h2>More comparisons and reverse-pricing guides</h2>
            <p>Check other platform switches or work backward from a fixed net payout.</p>
          </div>
        </div>
        <div class="directory-grid">
          <div class="directory-group">
            <h3>Related Comparisons</h3>
            <ul class="directory-list">
              ${otherComparisons
                .slice(0, 9)
                .map((c) => {
                  const p1 = byId.get(c.a);
                  const p2 = byId.get(c.b);
                  return `<li><a href="${basePath}compare/${c.slug}/"><span>${escapeHtml(p1.shortName)} vs ${escapeHtml(p2.shortName)}</span><span class="directory-meta">${escapeHtml(getPlatformModelShortLabel(p1))}/${escapeHtml(getPlatformModelShortLabel(p2))}</span></a></li>`;
                })
                .join('')}
            </ul>
          </div>
          <div class="directory-group">
            <h3>More Comparisons</h3>
            <ul class="directory-list">
              ${otherComparisons
                .slice(9)
                .map((c) => {
                  const p1 = byId.get(c.a);
                  const p2 = byId.get(c.b);
                  return `<li><a href="${basePath}compare/${c.slug}/"><span>${escapeHtml(p1.shortName)} vs ${escapeHtml(p2.shortName)}</span><span class="directory-meta">${escapeHtml(getPlatformModelShortLabel(p1))}/${escapeHtml(getPlatformModelShortLabel(p2))}</span></a></li>`;
                })
                .join('')}
            </ul>
          </div>
          <div class="directory-group">
            <h3>Reverse Pricing (${escapeHtml(platA.shortName)} vs ${escapeHtml(platB.shortName)})</h3>
            <ul class="directory-list">
              ${reverseGuides
                .map((rt) => {
                  const revA = calculateReversePrice(platA, rt.targetNet);
                  const revB = calculateReversePrice(platB, rt.targetNet);
                  return `<li><a href="${basePath}reverse-pricing/${rt.slug}/"><span>Take home ${formatWholeUSD(rt.targetNet)}</span><span class="directory-meta">${formatUSD(revA.requiredGross)} / ${formatUSD(revB.requiredGross)}</span></a></li>`;
                })
                .join('')}
            </ul>
          </div>
        </div>
      </section>

      ${renderAffiliateSection(config)}
      ${renderFaqs(cmp.faqs)}
    `;

    const html = renderLayout({
      config,
      data,
      basePath,
      assets,
      inlineBrandSvg: assets.inlineBrandSvg,
      routePath: route,
      pageType: 'compare',
      bodyAttrs: `data-compare-a="${escapeHtml(platA.id)}" data-compare-b="${escapeHtml(platB.id)}" data-default-price="${cmp.defaultPrice}" data-default-volume="${cmp.defaultVolume}"`,
      title,
      description,
      jsonLdGraph: {
        '@context': 'https://schema.org',
        '@graph': [
          buildWebAppSchema(config, canonicalUrl(config.baseUrl, route), title, description),
          buildFaqSchema(cmp.faqs)
        ]
      },
      contentHtml
    });

    await writeHtmlPage(relPath, html);
    generatedRoutes.push(route);
  }

  /* 4. 14 Reverse-Pricing Pages */
  for (const rt of data.reverseTargets || []) {
    const route = `reverse-pricing/${rt.slug}`;
    const relPath = `${route}/index.html`;
    const activePlatform = byId.get(rt.focusPlatform || rt.defaultPlatform || 'stripe');
    const targetWhole = formatWholeUSD(rt.targetNet);
    const targetExact = formatUSD(rt.targetNet);

    const ranked = comparePlatforms(
      data.platforms,
      { targetNet: rt.targetNet, monthlySales: rt.defaultVolume },
      'reverse'
    );
    const cheapest = ranked[0];
    const highest = ranked[ranked.length - 1];
    const morRanked = ranked.filter((r) => r.platform.isMoR);
    const cheapestMor = morRanked[0];

    const focusRev = calculateReversePrice(activePlatform, rt.targetNet, {
      monthlySales: rt.defaultVolume
    });

    const stripeIntlFx = calculateReversePrice(byId.get('stripe'), rt.targetNet, {
      isInternational: true,
      hasFx: true,
      monthlySales: rt.defaultVolume
    });
    const paypalIntlFx = calculateReversePrice(byId.get('paypal'), rt.targetNet, {
      isInternational: true,
      hasFx: true,
      monthlySales: rt.defaultVolume
    });
    const paddleRev = calculateReversePrice(byId.get('paddle'), rt.targetNet, {
      monthlySales: rt.defaultVolume
    });
    const polarIntl = calculateReversePrice(byId.get('polar'), rt.targetNet, {
      isInternational: true,
      monthlySales: rt.defaultVolume
    });

    const isFocused = Boolean(rt.focusPlatform);
    const pageHeading = isFocused
      ? `How Much to Charge on ${activePlatform.name} to Take Home ${targetWhole} (2026)`
      : `How Much to Charge to Take Home ${targetWhole} (2026 Reverse Fee Calculator)`;
    const title = isFocused
      ? `How Much to Charge on ${activePlatform.name} to Take Home ${targetWhole} (2026) | ${config.siteName}`
      : `How Much to Charge to Take Home ${targetWhole} (2026) | ${config.siteName}`;
    const description = isFocused
      ? `To take home ${targetExact} on ${activePlatform.name} (${activePlatform.headlineFee}), charge ${formatUSD(focusRev.requiredGross)} (${formatUSD(focusRev.totalFees)} in fees, ${formatPct(focusRev.effectiveRatePct)} effective). Compare all 9 platforms live.`
      : `To take home ${targetExact} net, charge ${formatUSD(cheapest.result.requiredGross)} on ${cheapest.platform.name}, ${formatUSD(cheapestMor.result.requiredGross)} on ${cheapestMor.platform.name} (MoR), or up to ${formatUSD(highest.result.requiredGross)} on ${highest.platform.name}.`;

    const heroSub = isFocused
      ? `To clear ${targetExact} net on ${activePlatform.name} (${activePlatform.headlineFee}), list your price at ${formatUSD(focusRev.requiredGross)}, covering ${formatUSD(focusRev.totalFees)} in fees (${formatPct(focusRev.effectiveRatePct)} effective rate).`
      : `For ${rt.audience} ${rt.useCase}. Depending on your payment stack, required list prices run from ${formatUSD(cheapest.result.requiredGross)} (${cheapest.platform.name}) to ${formatUSD(highest.result.requiredGross)} (${highest.platform.name}).`;

    const annualSpreadCheapestVsHighest = highest.result.annualFees - cheapest.result.annualFees;
    const annualSpreadCheapestVsMor = cheapestMor.result.annualFees - cheapest.result.annualFees;

    const faqs = isFocused
      ? [
          {
            q: `How much do I need to charge on ${activePlatform.name} to take home ${targetWhole}?`,
            a: `At ${activePlatform.name}'s standard 2026 rate (${activePlatform.headlineFee}), charge ${formatUSD(focusRev.requiredGross)} to clear ${formatUSD(focusRev.actualNet)} net after ${formatUSD(focusRev.totalFees)} in fees (${formatPct(focusRev.effectiveRatePct)} effective rate).`
          },
          {
            q: `Why is adding ${activePlatform.headlineFee} on top of ${targetWhole} too low?`,
            a: `${activePlatform.name} calculates its percentage cut against the gross buyer charge rather than your target net. Dividing by (1 minus the percentage rate) covers the fee charged on the markup itself.`
          },
          {
            q: `Which platform needs the lowest list price to net ${targetWhole}?`,
            a: `${cheapest.platform.name} needs the lowest domestic list price at ${formatUSD(cheapest.result.requiredGross)} (${formatUSD(cheapest.result.totalFees)} fee). Among Merchant of Record options handling VAT and sales tax, ${cheapestMor.platform.name} is lowest domestically at ${formatUSD(cheapestMor.result.requiredGross)}.`
          },
          {
            q: `What do ${activePlatform.name} fees total per year at ${rt.defaultVolume} sales per month?`,
            a: `At ${rt.defaultVolume} monthly sales netting ${targetWhole} each, ${activePlatform.name} fees come to ${formatUSD(focusRev.annualFees)} per year with ${formatUSD(focusRev.monthlyNet)}/month net take-home.`
          }
        ]
      : [
          {
            q: `How much should I charge to take home ${targetWhole} after fees?`,
            a: `On US domestic payments, charge ${formatUSD(cheapest.result.requiredGross)} on ${cheapest.platform.name}, ${formatUSD(cheapestMor.result.requiredGross)} on ${cheapestMor.platform.name} (Merchant of Record), or ${formatUSD(paddleRev.requiredGross)} on Paddle (all-inclusive MoR). On freelance marketplaces, Upwork requires ${formatUSD(calculateReversePrice(byId.get('upwork'), rt.targetNet).requiredGross)} and Fiverr requires ${formatUSD(highest.result.requiredGross)}.`
          },
          {
            q: `Which Merchant of Record requires the lowest price to net ${targetWhole}?`,
            a: `For domestic US orders, ${cheapestMor.platform.name} requires ${formatUSD(cheapestMor.result.requiredGross)} (${formatUSD(cheapestMor.result.totalFees)} fee). For international card orders, Paddle stays at ${formatUSD(paddleRev.requiredGross)} compared to Polar.sh international at ${formatUSD(polarIntl.requiredGross)}.`
          },
          {
            q: `How do international cards and FX spreads affect the required price for ${targetWhole} net?`,
            a: `With international card and currency conversion toggles enabled, Stripe rises from ${formatUSD(cheapest.result.requiredGross)} to ${formatUSD(stripeIntlFx.requiredGross)} and PayPal rises to ${formatUSD(paypalIntlFx.requiredGross)}, putting Paddle's flat ${formatUSD(paddleRev.requiredGross)} ahead on overseas sales.`
          },
          {
            q: `What is the annual fee spread across platforms at ${rt.defaultVolume} sales per month?`,
            a: `At ${rt.defaultVolume} orders per month netting ${targetWhole} each, annual fees span from ${formatUSD(cheapest.result.annualFees)} on ${cheapest.platform.name} to ${formatUSD(highest.result.annualFees)} on ${highest.platform.name}, a difference of ${formatUSD(annualSpreadCheapestVsHighest)} per year.`
          }
        ];

    const relatedComparisons = data.comparisons
      .filter((c) => (isFocused ? c.a === activePlatform.id || c.b === activePlatform.id : true))
      .slice(0, 7);
    const otherTargets = (data.reverseTargets || []).filter((other) => other.slug !== rt.slug);

    const contentHtml = `
      <section class="page-head">
        <nav class="breadcrumb" aria-label="Breadcrumb">
          <a href="${basePath}">Home</a>
          <span>/</span>
          <a href="${basePath}#reverse-pricing">Reverse Pricing</a>
          <span>/</span>
          <span>${isFocused ? `${escapeHtml(activePlatform.name)} ${targetWhole} Net` : `Take Home ${targetWhole}`}</span>
        </nav>
        <h1>${escapeHtml(pageHeading)}</h1>
        <p>${escapeHtml(heroSub)}</p>
        <div class="page-meta">
          <span>Target net ${targetExact}</span>
          <span>${escapeHtml(activePlatform.shortName)}: ${formatUSD(focusRev.requiredGross)}</span>
          <span>Lowest domestic: ${formatUSD(cheapest.result.requiredGross)}</span>
          <span>Verified ${escapeHtml(verifiedLabel)}</span>
        </div>
      </section>

      ${renderSingleCalculatorWidget(
        data.platforms,
        activePlatform,
        'reverse',
        {
          mode: 'reverse',
          amount: rt.targetNet,
          monthlySales: rt.defaultVolume
        },
        config
      )}

      ${activePlatform.sunsetNotice ? renderSunsetNotice(basePath, activePlatform) : ''}
      ${renderAdSlot(config)}

      <section class="section compare-grid">
        <div class="directory-group">
          <h3>Domestic vs. international list price (${targetWhole} net)</h3>
          <ul class="gotchas-list">
            <li><strong>Stripe domestic (2.9% + $0.30):</strong> Charge <strong>${formatUSD(cheapest.result.requiredGross)}</strong> (${formatUSD(cheapest.result.totalFees)} fee).</li>
            <li><strong>Polar.sh domestic MoR (4.0% + $0.40):</strong> Charge <strong>${formatUSD(cheapestMor.result.requiredGross)}</strong> (${formatUSD(cheapestMor.result.totalFees)} fee, VAT handled).</li>
            <li><strong>Paddle all-in MoR (5.0% + $0.50):</strong> Charge <strong>${formatUSD(paddleRev.requiredGross)}</strong> globally with no international or FX add-ons.</li>
            <li><strong>Stripe international + FX (5.4% + $0.30):</strong> Charge <strong>${formatUSD(stripeIntlFx.requiredGross)}</strong> (${formatUSD(stripeIntlFx.totalFees)} fee).</li>
            <li><strong>PayPal international + FX (7.99% + $0.49):</strong> Charge <strong>${formatUSD(paypalIntlFx.requiredGross)}</strong> (${formatUSD(paypalIntlFx.totalFees)} fee).</li>
          </ul>
        </div>
        <div class="directory-group">
          <h3>Pricing notes and annual spread</h3>
          <p style="margin:0 0 10px;font-size:0.86rem;color:var(--ink-secondary)">${escapeHtml(rt.tip)}</p>
          <ul class="gotchas-list">
            <li><strong>Annual fee spread (${rt.defaultVolume} sales/mo):</strong> ${formatUSD(cheapest.result.annualFees)}/yr on ${escapeHtml(cheapest.platform.name)} vs. ${formatUSD(highest.result.annualFees)}/yr on ${escapeHtml(highest.platform.name)} (<strong>${formatUSD(annualSpreadCheapestVsHighest)}/yr</strong> gap).</li>
            <li><strong>MoR tax compliance delta:</strong> Moving from ${escapeHtml(cheapest.platform.name)} to ${escapeHtml(cheapestMor.platform.name)} adds ${formatUSD(annualSpreadCheapestVsMor)}/yr at this volume in exchange for global VAT and sales tax remittance.</li>
            <li><strong>Clean retail rounding:</strong> Use the suggested price points under the receipt above to pick a clean whole-dollar price while keeping at least ${targetExact} net.</li>
          </ul>
        </div>
      </section>

      ${renderComparisonTableBlock(basePath, config, data.platforms, true, {
        mode: 'reverse',
        amount: rt.targetNet,
        monthlySales: rt.defaultVolume,
        baselinePlatformId: activePlatform.id
      })}

      <section class="section">
        <div class="section-head">
          <div>
            <h2>Related calculators, comparisons, and targets</h2>
            <p>Inspect single-platform schedules or check other net income targets.</p>
          </div>
        </div>
        <div class="directory-grid">
          <div class="directory-group">
            <h3>Platform &amp; Comparisons</h3>
            <ul class="directory-list">
              <li><a href="${basePath}calculators/${activePlatform.id}-fee-calculator/"><span>${escapeHtml(activePlatform.name)} Fee Calculator</span><span class="directory-meta">${escapeHtml(activePlatform.headlineFee)}</span></a></li>
              ${relatedComparisons
                .map((c) => {
                  const p1 = byId.get(c.a);
                  const p2 = byId.get(c.b);
                  return `<li><a href="${basePath}compare/${c.slug}/"><span>${escapeHtml(p1.shortName)} vs ${escapeHtml(p2.shortName)}</span><span class="directory-meta">${escapeHtml(getPlatformModelShortLabel(p1))}/${escapeHtml(getPlatformModelShortLabel(p2))}</span></a></li>`;
                })
                .join('')}
            </ul>
          </div>
          <div class="directory-group">
            <h3>General Net Targets</h3>
            <ul class="directory-list">
              ${otherTargets
                .filter((other) => !other.focusPlatform)
                .map((other) => {
                  const oLabel = formatWholeUSD(other.targetNet);
                  const oLow = comparePlatforms(data.platforms, { targetNet: other.targetNet }, 'reverse')[0];
                  return `<li><a href="${basePath}reverse-pricing/${other.slug}/"><span>Take home ${oLabel}</span><span class="directory-meta">from ${formatUSD(oLow.result.requiredGross)}</span></a></li>`;
                })
                .join('')}
            </ul>
          </div>
          <div class="directory-group">
            <h3>Platform-Specific Targets</h3>
            <ul class="directory-list">
              ${otherTargets
                .filter((other) => Boolean(other.focusPlatform))
                .map((other) => {
                  const ofp = byId.get(other.focusPlatform);
                  const orev = calculateReversePrice(ofp, other.targetNet);
                  return `<li><a href="${basePath}reverse-pricing/${other.slug}/"><span>${escapeHtml(ofp.shortName)} net ${formatWholeUSD(other.targetNet)}</span><span class="directory-meta">${formatUSD(orev.requiredGross)}</span></a></li>`;
                })
                .join('')}
            </ul>
          </div>
        </div>
      </section>

      ${renderAffiliateSection(config)}
      ${renderFaqs(faqs)}
    `;

    const html = renderLayout({
      config,
      data,
      basePath,
      assets,
      inlineBrandSvg: assets.inlineBrandSvg,
      routePath: route,
      pageType: 'reverse',
      bodyAttrs: `data-platform="${escapeHtml(activePlatform.id)}" data-mode="reverse" data-default-amount="${rt.targetNet}" data-default-volume="${rt.defaultVolume}"`,
      title,
      description,
      jsonLdGraph: {
        '@context': 'https://schema.org',
        '@graph': [
          buildWebPageSchema(config, canonicalUrl(config.baseUrl, route), title, description),
          buildWebAppSchema(config, canonicalUrl(config.baseUrl, route), title, description),
          buildBreadcrumbSchema(config, [
            { name: 'Home', route: '' },
            { name: 'Reverse Pricing', route: 'reverse-pricing/take-home-100' },
            { name: isFocused ? `${activePlatform.name} ${targetWhole} Net` : `Take Home ${targetWhole}`, route }
          ]),
          buildFaqSchema(faqs)
        ]
      },
      contentHtml
    });

    await writeHtmlPage(relPath, html);
    generatedRoutes.push(route);
  }

  /* 5. About Page */
  {
    const route = 'about';
    const relPath = 'about/index.html';
    const title = `About & Fee Methodology | ${config.siteName}`;
    const description =
      'How TakeHomeCalc models 2026 platform fees, Merchant of Record tax trade-offs, cent-level rounding, and reverse-pricing equations.';
    const aboutFaqs = [
      {
        q: 'How often are fee schedules verified?',
        a: `All 9 platform schedules are checked against official 2026 pricing documentation (last verified ${verifiedLabel}), including platform status changes such as Lemon Squeezy's March 31, 2027 wind-down.`
      },
      {
        q: 'How accurate is the Reverse Pricing solver?',
        a: 'TakeHomeCalc solves the algebraic gross-up equation and checks surrounding one-cent increments so the forward-rounded net payout lands within $0.00 to $0.02 of your target.'
      }
    ];

    const sourceTableRows = data.platforms
      .map(
        (p) => `
        <tr>
          <td><a href="${basePath}calculators/${p.id}-fee-calculator/"><strong>${escapeHtml(p.name)}</strong></a></td>
          <td class="mono">${escapeHtml(p.headlineFee)}</td>
          <td>${p.isMoR ? 'Merchant of Record' : escapeHtml(p.category)}</td>
          <td><a href="${escapeHtml(p.sourceUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(p.sourceLabel || 'Pricing page')}</a></td>
          <td class="mono">${escapeHtml(p.verifiedDate || verifiedLabel)}</td>
        </tr>
      `
      )
      .join('');

    const contentHtml = `
      <section class="page-head">
        <nav class="breadcrumb" aria-label="Breadcrumb">
          <a href="${basePath}">Home</a>
          <span>/</span>
          <span>About</span>
        </nav>
        <h1>About ${escapeHtml(config.siteName)}</h1>
        <p>Fee formulas, rounding rules, and primary pricing documentation behind the 2026 calculators.</p>
        <div class="page-meta">
          <span>9 platforms</span>
          <span>Verified ${escapeHtml(verifiedLabel)}</span>
          <span>Static client-side math</span>
        </div>
      </section>

      <section class="prose-section">
        <article class="prose">
          <h2>Why this reference exists</h2>
          <p>
            Comparing payment providers by headline percentage alone misses fixed per-order fees, international card surcharges, currency conversion spreads, and whether the provider handles VAT and US sales tax as a Merchant of Record. TakeHomeCalc puts those rules into one transparent ledger with step-by-step math and direct links to each provider's published pricing page.
          </p>
          <h2>Calculation rules</h2>
          <ul>
            <li><strong>Line-item cent rounding:</strong> Each active fee rule is computed as <code>gross * rate + fixed</code>, rounded to the nearest cent, and summed into total fees, effective percentage, monthly net, and annual fees.</li>
            <li><strong>Reverse-pricing solver:</strong> Starting from <code>(targetNet + fixedFees) / (1 - percentageRate)</code>, the solver checks a +/- 10-cent window through the forward calculator so per-line rounding stays within $0.02 of your target net.</li>
            <li><strong>Break-even crossover:</strong> On comparison pages, the break-even price solves where two linear fee schedules intersect, or notes when one provider costs less across every order size.</li>
            <li><strong>Local execution:</strong> Every calculation, filter, sort, and CSV export runs inside your browser from static HTML and JavaScript.</li>
          </ul>
          <h2>Quick links</h2>
          <p>
            Open the <a href="${basePath}">main 9-platform ledger</a>, review <a href="${basePath}compare/lemon-squeezy-vs-paddle/">Lemon Squeezy vs Paddle</a> for 2027 migration planning, or read the <a href="${basePath}privacy/">Privacy Policy</a>.
          </p>
        </article>
      </section>

      <section class="section">
        <div class="section-head">
          <div>
            <h2>Primary fee sources</h2>
            <p>Official pricing pages used to verify the 2026 schedules.</p>
          </div>
        </div>
        <div class="table-wrap">
          <table class="ledger-table">
            <thead>
              <tr>
                <th>Platform</th>
                <th>Published Base Rate</th>
                <th>Model</th>
                <th>Official Source</th>
                <th>Verified</th>
              </tr>
            </thead>
            <tbody>${sourceTableRows}</tbody>
          </table>
        </div>
      </section>

      ${renderFaqs(aboutFaqs)}
    `;

    const html = renderLayout({
      config,
      data,
      basePath,
      assets,
      inlineBrandSvg: assets.inlineBrandSvg,
      routePath: route,
      pageType: 'about',
      title,
      description,
      jsonLdGraph: {
        '@context': 'https://schema.org',
        '@graph': [
          buildWebAppSchema(config, canonicalUrl(config.baseUrl, route), title, description),
          buildFaqSchema(aboutFaqs)
        ]
      },
      contentHtml
    });

    await writeHtmlPage(relPath, html);
    generatedRoutes.push(route);
  }

  /* 6. Privacy Page */
  {
    const route = 'privacy';
    const relPath = 'privacy/index.html';
    const title = `Privacy Policy | ${config.siteName}`;
    const description =
      'TakeHomeCalc computes fees locally with self-hosted fonts and zero server storage of calculator inputs. Read our plain-English privacy policy.';
    const privacyFaqs = [
      {
        q: 'Are calculator inputs sent to a server?',
        a: 'No. Prices, target net values, sales volumes, and CSV exports run entirely inside your browser without network requests to a backend API.'
      },
      {
        q: 'Does this site load fonts from third-party CDNs?',
        a: 'No. All Newsreader, IBM Plex Sans, and IBM Plex Mono WOFF2 font files are self-hosted directly alongside the site assets.'
      }
    ];

    const hasAds = Boolean(config.adsenseClientId && config.adsenseClientId.trim());

    const contentHtml = `
      <section class="page-head">
        <nav class="breadcrumb" aria-label="Breadcrumb">
          <a href="${basePath}">Home</a>
          <span>/</span>
          <span>Privacy Policy</span>
        </nav>
        <h1>Privacy Policy</h1>
        <p>Effective ${escapeHtml(verifiedLabel)}. How this static site handles inputs, fonts, browser storage, and third-party scripts.</p>
      </section>

      <section class="prose-section">
        <article class="prose">
          <h2>1. Local-only fee calculations</h2>
          <p>
            Every figure you enter into ${escapeHtml(config.siteName)}, including sale prices, target net payouts, monthly volumes, toggle selections, and downloaded CSV files, stays on your device. There is no application database and no server endpoint receiving calculator inputs.
          </p>
          <h2>2. Self-hosted typography</h2>
          <p>
            All typeface files (Newsreader, IBM Plex Sans, and IBM Plex Mono in WOFF2 format) are self-hosted from this site's static assets. Loading a page does not send requests to Google Fonts or external font CDNs.
          </p>
          <h2>3. Browser storage</h2>
          <p>
            Switching between light and dark theme writes one key (<code>takehomecalc-theme</code>) to browser <code>localStorage</code>. No account cookies or session identifiers are created by TakeHomeCalc.
          </p>
          <h2>4. Partner links and advertising</h2>
          <p>
            Outbound partner links to services such as Wise Business, Paddle, Polar.sh, and Shopify are marked with <code>rel="sponsored noopener noreferrer"</code> and may pay a referral fee. ${
              hasAds
                ? 'This site currently loads Google AdSense (<code>adsbygoogle.js</code>) to display ads; Google may set cookies or use device signals according to Google Advertising Privacy Policies.'
                : 'When advertising is disabled in site configuration, no ad scripts are loaded.'
            }
          </p>
          <h2>5. Methodology and contact</h2>
          <p>
            See the <a href="${basePath}about/">About &amp; Fee Methodology</a> page for official pricing links, or return to the <a href="${basePath}">Fee Calculator</a>.
          </p>
        </article>
      </section>

      ${renderFaqs(privacyFaqs)}
    `;

    const html = renderLayout({
      config,
      data,
      basePath,
      assets,
      inlineBrandSvg: assets.inlineBrandSvg,
      routePath: route,
      pageType: 'privacy',
      title,
      description,
      jsonLdGraph: {
        '@context': 'https://schema.org',
        '@graph': [
          buildWebAppSchema(config, canonicalUrl(config.baseUrl, route), title, description),
          buildFaqSchema(privacyFaqs)
        ]
      },
      contentHtml
    });

    await writeHtmlPage(relPath, html);
    generatedRoutes.push(route);
  }

  /* 7. sitemap.xml, robots.txt, ads.txt */
  const sitemapXml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${generatedRoutes
  .map((route) => {
    const loc = canonicalUrl(config.baseUrl, route);
    const priority =
      route === ''
        ? '1.0'
        : route.startsWith('calculators/') ||
            route.startsWith('compare/') ||
            route.startsWith('reverse-pricing/')
          ? '0.8'
          : '0.5';
    return `  <url>
    <loc>${escapeHtml(loc)}</loc>
    <lastmod>${escapeHtml(data.lastUpdated)}</lastmod>
    <priority>${priority}</priority>
  </url>`;
  })
  .join('\n')}
</urlset>
`;
  await fs.writeFile(path.join(DIST_DIR, 'sitemap.xml'), sitemapXml, 'utf8');

  const robotsTxt = `User-agent: *
Allow: /

Sitemap: ${config.baseUrl}/sitemap.xml
`;
  await fs.writeFile(path.join(DIST_DIR, 'robots.txt'), robotsTxt, 'utf8');

  if (config.adsenseClientId && config.adsenseClientId.trim()) {
    const pubId = config.adsenseClientId.trim().replace(/^ca-/, '');
    const adsTxt = `google.com, ${pubId}, DIRECT, f08c47fec0942fa0\n`;
    await fs.writeFile(path.join(DIST_DIR, 'ads.txt'), adsTxt, 'utf8');
  }

  console.log(
    `Built TakeHomeCalc (${basePath}): ${generatedRoutes.length} HTML pages, ${assets.cssFile} (${assets.cssBytes} B), ${assets.jsFile} (${assets.jsBytes} B), ${FONT_FILES.length} WOFF2 fonts, favicon.svg`
  );
}

main().catch((err) => {
  console.error('Build failed:', err);
  process.exit(1);
});
