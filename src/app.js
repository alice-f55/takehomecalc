import { platforms, basePath, productUrl } from 'takehomecalc:runtime';
import {
  calculateTakeHome,
  calculateReversePrice,
  comparePlatforms,
  buildFormulaSteps,
  suggestRoundPrices,
  computeBreakeven,
  formatUSD,
  formatPct
} from './calc.mjs';

const THEME_KEY = 'takehomecalc-theme';
const ROOT_PATH = (basePath || '/').replace(/\/?$/, '/');

const SUN_ICON =
  '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><circle cx="8" cy="8" r="3"/><path d="M8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M12.6 3.4l-1.1 1.1M4.5 11.5l-1.1 1.1"/></svg>';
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

function formatWholeUSD(value) {
  const num = Number(value) || 0;
  return `$${Math.round(num).toLocaleString('en-US')}`;
}

function renderKitCtaElement(container, cta) {
  if (!container || !cta) return;
  const href = (productUrl || '').trim() || '#pricing-kit';
  const extAttrs = href.startsWith('http') ? ' target="_blank" rel="noopener noreferrer"' : '';
  container.className = `kit-cta kit-cta-${cta.variant}`;
  container.innerHTML =
    `<div class="kit-cta-body">` +
    `<span class="kit-cta-badge">${escapeHtml(cta.badge)}</span>` +
    `<p class="kit-cta-title">${escapeHtml(cta.title)}</p>` +
    `<p class="kit-cta-desc">${escapeHtml(cta.body)}</p>` +
    `</div>` +
    `<div class="kit-cta-actions">` +
    `<a class="btn btn-primary kit-cta-btn" href="${escapeHtml(href)}"${extAttrs}>Get the 2026 Kit &mdash; $7</a>` +
    `<a class="kit-cta-link" href="#pricing-kit">Preview 7 sheets &darr;</a>` +
    `</div>`;
}

function updateSingleDynamicKitCta(container, byId, activePlatform, result, opts, mode) {
  if (!container || !activePlatform) return;
  const grossOrder = result.requiredGross ?? result.gross ?? 0;
  const monthlySales = Math.max(1, Math.round(Number(opts.monthlySales) || 50));
  const annualOrders = monthlySales * 12;

  const baseAltOpts = {
    gross: grossOrder,
    targetNet: opts.targetNet ?? grossOrder,
    monthlySales,
    isInternational: Boolean(opts.isInternational),
    hasFx: Boolean(opts.hasFx)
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

    const bestLive = polarRes.annualFees <= paddleRes.annualFees ? { p: polar, r: polarRes } : { p: paddle, r: paddleRes };
    const liveDiff = Math.max(0, result.annualFees - bestLive.r.annualFees);

    const lsRealisticAnnual = annualOrders * (grossOrder * 0.06375 + 0.5);
    const polarRealisticAnnual = annualOrders * (grossOrder * 0.04675 + 0.4);
    const paddleRealisticAnnual = annualOrders * (grossOrder * 0.05 + 0.5);
    const bestRealisticName = polarRealisticAnnual <= paddleRealisticAnnual ? 'Polar.sh' : 'Paddle';
    const realisticSavings = Math.max(0, lsRealisticAnnual - Math.min(polarRealisticAnnual, paddleRealisticAnnual));

    const showSavings = Math.max(liveDiff, realisticSavings);
    const targetName = liveDiff >= realisticSavings ? bestLive.p.shortName : bestRealisticName;
    const roi = showSavings >= 14 ? Math.round(showSavings / 7) : 0;

    renderKitCtaElement(container, {
      variant: 'sunset',
      badge: roi >= 2 ? `Mar 31, 2027 Sunset · ${roi.toLocaleString('en-US')}x ROI on $7` : 'Mar 31, 2027 Sunset',
      title:
        showSavings >= 14
          ? `Lemon Squeezy winds down Mar 31, 2027 — save ~${formatWholeUSD(showSavings)}/yr moving to ${targetName}`
          : 'Plan your Lemon Squeezy migration before March 31, 2027',
      body:
        'Once international (+1.5%), PayPal (+1.5%), and subscription (+0.5%) add-ons stack, migration pays back fast. Get the 7-sheet ROI workbook, 90-day SOP, webhook event map, and 2 customer email templates ($7).'
    });
    return;
  }

  const highFeeIds = new Set(['gumroad', 'etsy', 'fiverr', 'upwork', 'paypal']);
  if (highFeeIds.has(activePlatform.id)) {
    let bestAlt = null;
    if (activePlatform.id === 'gumroad' || activePlatform.id === 'etsy') {
      for (const cand of [byId.get('polar'), byId.get('paddle')].filter(Boolean)) {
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
      renderKitCtaElement(container, {
        variant: 'savings',
        badge: `${roi.toLocaleString('en-US')}x ROI on $7`,
        title: `You're paying ~${formatWholeUSD(annualDiff)}/yr more in fees vs ${bestAlt.platform.name}`,
        body:
          'Model blended intl/FX mix, refund fee drag, 4-tier SKU P&L, and your migration payback period offline in the 7-sheet Excel & Google Sheets Kit ($7).'
      });
      return;
    }
  }

  renderKitCtaElement(container, {
    variant: 'pro',
    badge: '7-Sheet Excel + Playbook · $7',
    title: `Go beyond single-price math for ${activePlatform.name}`,
    body:
      'This web ledger prices one SKU at a time. Model 4-tier SKU P&L, blended international & refund drag, affiliate cuts, and global VAT/MoR thresholds offline in Excel & Google Sheets.'
  });
}

function updateCompareDynamicKitCta(container, platA, platB, resA, resB, state) {
  if (!container) return;
  const annualDiff = Math.abs(resA.annualFees - resB.annualFees);
  const hasLemon = platA.id === 'lemonsqueezy' || platB.id === 'lemonsqueezy';

  if (hasLemon) {
    const annualOrders = Math.max(1, Number(state.monthlySales) || 100) * 12;
    const grossOrder = Math.max(resA.requiredGross ?? resA.gross ?? 0, resB.requiredGross ?? resB.gross ?? 0, Number(state.amount) || 0);
    const other = platA.id === 'lemonsqueezy' ? platB : platA;
    const lsRealistic = annualOrders * (grossOrder * 0.06375 + 0.5);
    const otherRate =
      other.id === 'polar' ? 0.04675 : other.id === 'paddle' ? 0.05 : other.id === 'stripe' ? 0.03825 : 0.05;
    const otherFixed = other.id === 'polar' ? 0.4 : other.id === 'stripe' ? 0.3 : 0.5;
    const otherRealistic = annualOrders * (grossOrder * otherRate + otherFixed);
    const realisticSavings = Math.max(0, lsRealistic - otherRealistic);
    const headlineSav = Math.max(annualDiff, realisticSavings);
    const roi = headlineSav >= 14 ? Math.round(headlineSav / 7) : 0;

    renderKitCtaElement(container, {
      variant: 'sunset',
      badge: roi >= 2 ? `Mar 31, 2027 Sunset · ${roi.toLocaleString('en-US')}x ROI on $7` : 'Mar 31, 2027 Sunset',
      title:
        headlineSav >= 14
          ? `Lemon Squeezy -> ${other.shortName}: ~${formatWholeUSD(headlineSav)}/yr realistic fee gap before the 2027 cutoff`
          : `Plan your Lemon Squeezy -> ${other.shortName} cutover before March 31, 2027`,
      body:
        'Model stacked intl (+1.5%), PayPal (+1.5%), and subscription (+0.5%) add-ons, dev migration hours, and churn payback — plus get the 90-day SOP, webhook event map & customer emails in the $7 Kit.'
    });
    return;
  }

  if (annualDiff >= 14) {
    const winner = resA.annualFees < resB.annualFees ? platA : platB;
    const loser = resA.annualFees < resB.annualFees ? platB : platA;
    const roi = Math.round(annualDiff / 7);
    renderKitCtaElement(container, {
      variant: 'savings',
      badge: `${roi.toLocaleString('en-US')}x ROI on $7`,
      title: `${formatUSD(annualDiff)}/yr fee spread between ${winner.shortName} and ${loser.shortName}`,
      body:
        'Test blended international/FX mix, refund fee drag, 4-tier SKU P&L, migration payback days, and global VAT compliance thresholds offline in the 7-sheet Excel & Google Sheets Kit ($7).'
    });
    return;
  }

  renderKitCtaElement(container, {
    variant: 'pro',
    badge: '7-Sheet Excel + Playbook · $7',
    title: `Stress-test ${platA.shortName} vs ${platB.shortName} across your full SKU lineup`,
    body:
      'Go beyond one-price math: model blended intl/refund fee drag, 4-tier unit economics, affiliate cuts, and global VAT/MoR thresholds offline in Excel & Google Sheets.'
  });
}

function initKitPreviewTabs() {
  document.querySelectorAll('[data-kit-preview]').forEach((wrap) => {
    const tabs = [...wrap.querySelectorAll('[data-kit-tab]')];
    const panels = [...wrap.querySelectorAll('[data-kit-panel]')];
    if (!tabs.length || !panels.length) return;

    const activate = (key) => {
      tabs.forEach((tab) => {
        const on = tab.dataset.kitTab === key;
        tab.classList.toggle('active', on);
        tab.setAttribute('aria-selected', String(on));
        tab.tabIndex = on ? 0 : -1;
      });
      panels.forEach((panel) => {
        panel.hidden = panel.dataset.kitPanel !== key;
      });
    };

    tabs.forEach((tab, idx) => {
      tab.addEventListener('click', () => activate(tab.dataset.kitTab));
      tab.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
          e.preventDefault();
          const nextIdx = (idx + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length;
          tabs[nextIdx].focus();
          activate(tabs[nextIdx].dataset.kitTab);
        }
      });
    });
  });
}

function initThemeToggle() {
  const btn = document.getElementById('theme-toggle');
  const root = document.documentElement;

  const getPreferred = () => {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches
      ? 'dark'
      : 'light';
  };

  const applyTheme = (theme) => {
    root.dataset.theme = theme;
    if (!btn) return;
    const isDark = theme === 'dark';
    btn.setAttribute('aria-pressed', String(isDark));
    btn.setAttribute('aria-label', isDark ? 'Switch to light theme' : 'Switch to dark theme');
    btn.innerHTML = isDark ? `${SUN_ICON}<span>Light</span>` : `${MOON_ICON}<span>Dark</span>`;
  };

  applyTheme(getPreferred());

  if (btn) {
    btn.addEventListener('click', () => {
      const next = root.dataset.theme === 'dark' ? 'light' : 'dark';
      localStorage.setItem(THEME_KEY, next);
      applyTheme(next);
    });
  }

  if (window.matchMedia) {
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (e) => {
      if (!localStorage.getItem(THEME_KEY)) {
        applyTheme(e.matches ? 'dark' : 'light');
      }
    });
  }
}

function readQueryState(defaults, validIds) {
  const params = new URLSearchParams(window.location.search);
  const next = { ...defaults };

  const mode = params.get('mode');
  if (mode === 'takehome' || mode === 'reverse') next.mode = mode;

  const platform = params.get('platform');
  if (platform && validIds && validIds.has(platform)) next.platformId = platform;

  const amount = Number(params.get('amount'));
  if (params.has('amount') && Number.isFinite(amount) && amount >= 0) next.amount = amount;

  const volume = Number(params.get('volume'));
  if (params.has('volume') && Number.isFinite(volume) && volume >= 1) {
    next.monthlySales = Math.round(volume);
  }

  if (params.get('intl') === '1') next.isInternational = true;
  if (params.get('fx') === '1') next.hasFx = true;
  if (params.get('tax') === '1') next.stripeTax = true;
  if (params.get('discover') === '1') next.gumroadDiscover = true;
  if (params.get('paypal') === '1') next.lemonPaypal = true;
  if (params.get('sub') === '1') next.lemonSubscription = true;

  const ads = params.get('ads');
  if (ads === '12' || ads === '15' || ads === 'none') next.etsyOffsiteAds = ads;

  return next;
}

function syncQueryState(state, defaults, includePlatform) {
  try {
    const params = new URLSearchParams();
    if (state.mode !== defaults.mode) params.set('mode', state.mode);
    if (includePlatform && state.platformId !== defaults.platformId) {
      params.set('platform', state.platformId);
    }
    if (Number(state.amount) !== Number(defaults.amount)) params.set('amount', String(state.amount));
    if (Number(state.monthlySales) !== Number(defaults.monthlySales)) {
      params.set('volume', String(state.monthlySales));
    }
    if (state.isInternational) params.set('intl', '1');
    if (state.hasFx) params.set('fx', '1');
    if (state.stripeTax) params.set('tax', '1');
    if (state.gumroadDiscover) params.set('discover', '1');
    if (state.lemonPaypal) params.set('paypal', '1');
    if (state.lemonSubscription) params.set('sub', '1');
    if (state.etsyOffsiteAds && state.etsyOffsiteAds !== 'none') {
      params.set('ads', state.etsyOffsiteAds);
    }

    const qs = params.toString();
    const target = `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash}`;
    window.history.replaceState(null, '', target);
  } catch {
    // Ignore history API restrictions on non-HTTP origins.
  }
}

function buildCalcOptions(state) {
  return {
    gross: state.amount,
    targetNet: state.amount,
    monthlySales: state.monthlySales,
    isInternational: state.isInternational,
    hasFx: state.hasFx,
    stripeTax: state.stripeTax,
    gumroadDiscover: state.gumroadDiscover,
    lemonPaypal: state.lemonPaypal,
    lemonSubscription: state.lemonSubscription,
    etsyOffsiteAds: state.etsyOffsiteAds
  };
}

function formatRuleFormula(item) {
  const parts = [];
  if (item.ratePct > 0) parts.push(`${item.ratePct}%`);
  if (item.fixed > 0) parts.push(`$${item.fixed.toFixed(2)}`);
  return parts.length ? parts.join(' + ') : '$0.00';
}

function renderSplitBar(container, result, platform) {
  if (!container) return;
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

  container.innerHTML =
    `<div class="split-legend">` +
    `<span><span class="split-dot" style="background:var(--accent)"></span>Net ${formatPct(netPct)}</span>` +
    `<span><span class="split-dot" style="background:var(--deduction)"></span>Base fees ${formatPct(basePct)}</span>` +
    `${addonLegend}</div>` +
    `<div class="split-track" role="img" aria-label="Split bar: ${formatPct(netPct)} net take-home and ${formatPct(result.effectiveRatePct)} total fees">` +
    `<div class="split-seg-net" style="width:${netPct.toFixed(2)}%"></div>` +
    `<div class="split-seg-base" style="width:${basePct.toFixed(2)}%"></div>` +
    `<div class="split-seg-addon" style="width:${addonPct.toFixed(2)}%"></div></div>`;
}

function renderBreakdownRows(tbody, result, mode) {
  if (!tbody) return;
  const gross = result.requiredGross ?? result.gross ?? 0;
  const net = result.actualNet ?? result.netAmount ?? 0;

  const rows = [
    `<tr><td>${mode === 'reverse' ? 'Required list price' : 'Gross sale price'}</td><td class="num">&mdash;</td><td class="num"><strong>${formatUSD(gross)}</strong></td></tr>`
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

  tbody.innerHTML = rows.join('');
}

function renderFormulaProof(container, platform, options, result, mode) {
  if (!container) return;
  const steps = buildFormulaSteps(platform, options, result, mode === 'reverse' ? 'reverse' : 'forward');
  const stepsEl = container.querySelector('[data-formula-steps]') || container;
  const sourceEl = container.querySelector('[data-formula-source]');
  const listHtml = steps.map((line) => `<li>${escapeHtml(line)}</li>`).join('');
  const sourceHtml = platform.sourceUrl
    ? `<span>Source: <a href="${escapeHtml(platform.sourceUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(platform.sourceLabel || platform.name)}</a></span><span>Verified ${escapeHtml(platform.verifiedDate || '2026')}</span>`
    : '';

  if (stepsEl === container) {
    container.innerHTML =
      `<ol class="formula-steps">${listHtml}</ol>` +
      (sourceHtml ? `<div class="formula-source">${sourceHtml}</div>` : '');
    return;
  }

  stepsEl.innerHTML = listHtml;
  if (sourceEl) sourceEl.innerHTML = sourceHtml;
}

function renderGotchas(container, platform) {
  if (!container || !platform) return;
  const items = Array.isArray(platform.gotchas) ? platform.gotchas : [];
  if (!items.length) {
    container.hidden = true;
    return;
  }
  container.hidden = false;
  container.innerHTML =
    `<p class="gotchas-title">${escapeHtml(platform.shortName)} fee notes</p>` +
    `<ul class="gotchas-list">${items.map((note) => `<li>${escapeHtml(note)}</li>`).join('')}</ul>`;
}

function renderRoundingHints(container, platform, targetNet, options, onApplyPrice) {
  if (!container) return;
  const suggestions = suggestRoundPrices(platform, targetNet, options);
  if (!suggestions.length) {
    container.hidden = true;
    container.innerHTML = '';
    return;
  }

  container.hidden = false;
  container.innerHTML =
    `<div class="rounding-strip-title">Cleaner retail price points above ${formatUSD(targetNet)} net</div>` +
    `<div class="rounding-options">` +
    suggestions
      .map(
        (item) =>
          `<button type="button" class="rounding-btn" data-round-price="${item.price}">` +
          `<span class="rounding-btn-price">Charge $${item.price}</span>` +
          `<span class="rounding-btn-meta">Keep ${formatUSD(item.netAmount)} (+${formatUSD(item.extraNet)}) · ${formatPct(item.effectiveRate)}</span></button>`
      )
      .join('') +
    `</div>`;

  container.querySelectorAll('button[data-round-price]').forEach((btn) => {
    btn.addEventListener('click', () => onApplyPrice(Number(btn.dataset.roundPrice)));
  });
}

function renderExtrasControls(container, platformsToShow, state, onChange) {
  if (!container) return;
  const blocks = [];

  for (const platform of platformsToShow) {
    for (const extra of platform.fees.extras || []) {
      const prefixLabel = platformsToShow.length > 1 ? `${platform.shortName}: ` : '';
      if (extra.type === 'checkbox') {
        const checked = Boolean(state[extra.id]) ? 'checked' : '';
        blocks.push(
          `<label class="toggle-item"><input type="checkbox" data-extra-id="${escapeHtml(extra.id)}" ${checked}>` +
            `<span class="toggle-meta"><span class="toggle-title">${escapeHtml(prefixLabel + extra.label)}</span>` +
            `<span class="toggle-desc">${escapeHtml(extra.description || '')}</span></span></label>`
        );
      } else if (extra.type === 'select') {
        const currentVal = String(state[extra.id] ?? 'none');
        const optionsHtml = (extra.options || [])
          .map(
            (opt) =>
              `<option value="${escapeHtml(opt.value)}" ${String(opt.value) === currentVal ? 'selected' : ''}>${escapeHtml(opt.label)}</option>`
          )
          .join('');
        blocks.push(
          `<div class="field"><label for="extra-${escapeHtml(extra.id)}">${escapeHtml(prefixLabel + extra.label)}</label>` +
            `<select id="extra-${escapeHtml(extra.id)}" data-extra-select="${escapeHtml(extra.id)}">${optionsHtml}</select>` +
            (extra.description ? `<div class="toggle-desc" style="margin-top:4px">${escapeHtml(extra.description)}</div>` : '') +
            `</div>`
        );
      }
    }
  }

  container.innerHTML = blocks.join('');

  container.querySelectorAll('input[data-extra-id]').forEach((input) => {
    input.addEventListener('change', () => {
      state[input.dataset.extraId] = input.checked;
      onChange();
    });
  });

  container.querySelectorAll('select[data-extra-select]').forEach((sel) => {
    sel.addEventListener('change', () => {
      state[sel.dataset.extraSelect] = sel.value;
      onChange();
    });
  });
}

function exportCsvRows(filename, state, entries) {
  const headers = [
    'Platform',
    'Merchant of Record',
    'Mode',
    state.mode === 'reverse' ? 'Target Net (USD)' : 'Gross Price (USD)',
    state.mode === 'reverse' ? 'Required Price (USD)' : 'Net Take-Home (USD)',
    'Total Fees (USD)',
    'Effective Rate (%)',
    'Monthly Sales',
    'Monthly Net (USD)',
    'Annual Fees (USD)'
  ];
  const rows = entries.map(({ platform, result }) => [
    platform.name,
    platform.isMoR ? 'Yes' : 'No',
    state.mode === 'reverse' ? 'Reverse Pricing' : 'Take-Home',
    state.amount.toFixed(2),
    (state.mode === 'reverse' ? result.requiredGross : result.netAmount).toFixed(2),
    result.totalFees.toFixed(2),
    result.effectiveRatePct.toFixed(2),
    state.monthlySales,
    result.monthlyNet.toFixed(2),
    result.annualFees.toFixed(2)
  ]);

  const escapeCsv = (val) => {
    const str = String(val ?? '');
    return /[",\n\r]/.test(str) ? `"${str.replaceAll('"', '""')}"` : str;
  };
  const lines = [headers.map(escapeCsv).join(','), ...rows.map((r) => r.map(escapeCsv).join(','))];
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function matchesCategory(platform, filter) {
  if (!filter || filter === 'all') return true;
  if (filter === 'mor') return Boolean(platform.isMoR);
  if (filter === 'processor') return /processor/i.test(platform.category || '');
  if (filter === 'marketplace') return /marketplace/i.test(platform.category || '');
  return true;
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

function renderModelBadge(platform) {
  const kind = getPlatformModelKind(platform);
  if (kind === 'mor') return '<span class="badge badge-mor">MoR</span>';
  if (kind === 'marketplace') return '<span class="badge badge-mkt">Marketplace</span>';
  return '<span class="badge badge-proc">Processor</span>';
}

function sortComparisonEntries(entries, sortKey, sortDir, mode) {
  const dir = sortDir === 'asc' ? 1 : -1;
  return [...entries].sort((a, b) => {
    switch (sortKey) {
      case 'name':
        return a.platform.name.localeCompare(b.platform.name) * dir;
      case 'fees':
        return (a.result.totalFees - b.result.totalFees) * dir;
      case 'rate':
        return (a.result.effectiveRatePct - b.result.effectiveRatePct) * dir;
      case 'monthly':
        return (a.result.monthlyNet - b.result.monthlyNet) * dir;
      case 'annual':
        return (a.result.annualFees - b.result.annualFees) * dir;
      case 'primary':
      default: {
        const valA = mode === 'reverse' ? a.result.requiredGross : a.result.netAmount;
        const valB = mode === 'reverse' ? b.result.requiredGross : b.result.netAmount;
        return (valA - valB) * dir;
      }
    }
  });
}

function renderComparisonTable(
  tableEl,
  allPlatforms,
  state,
  baselinePlatformId,
  sortState,
  onSelectPlatform
) {
  if (!tableEl) return [];
  const tbody = tableEl.querySelector('tbody');
  const priceColHead = tableEl.querySelector('[data-col-primary]');
  if (priceColHead) {
    priceColHead.textContent = state.mode === 'reverse' ? 'Required Price' : 'Net Take-Home';
  }

  tableEl.querySelectorAll('[data-sort-key]').forEach((btn) => {
    const isActive = btn.dataset.sortKey === sortState.key;
    if (isActive) {
      btn.dataset.sortDir = sortState.dir;
      btn.closest('th')?.setAttribute('aria-sort', sortState.dir === 'asc' ? 'ascending' : 'descending');
    } else {
      delete btn.dataset.sortDir;
      btn.closest('th')?.setAttribute('aria-sort', 'none');
    }
  });

  const opts = buildCalcOptions(state);
  const filtered = allPlatforms.filter((p) => matchesCategory(p, state.categoryFilter));
  const optimalRanked = comparePlatforms(filtered, opts, state.mode);
  const bestPlatformId = optimalRanked[0]?.platform.id || null;
  const sorted = sortComparisonEntries(optimalRanked, sortState.key, sortState.dir, state.mode);

  const baselineEntry =
    optimalRanked.find((r) => r.platform.id === baselinePlatformId) ||
    comparePlatforms(
      allPlatforms.filter((p) => p.id === baselinePlatformId),
      opts,
      state.mode
    )[0] ||
    optimalRanked[0];

  const baselineAnnualFees = baselineEntry ? baselineEntry.result.annualFees : 0;

  tbody.innerHTML = sorted
    .map(({ platform, result }) => {
      const isSelected = platform.id === baselinePlatformId;
      const isBest = platform.id === bestPlatformId;
      const savingsDelta = baselineAnnualFees - result.annualFees;

      let deltaHtml = '<span class="badge badge-proc">Baseline</span>';
      if (!isSelected) {
        if (Math.abs(savingsDelta) < 0.01) deltaHtml = '<span class="num">$0.00/yr</span>';
        else if (savingsDelta > 0) {
          deltaHtml = `<span class="delta-pos num">Save ${formatUSD(savingsDelta)}/yr</span>`;
        } else {
          deltaHtml = `<span class="delta-neg num">+${formatUSD(Math.abs(savingsDelta))}/yr</span>`;
        }
      }

      const primaryVal =
        state.mode === 'reverse' ? formatUSD(result.requiredGross) : formatUSD(result.netAmount);
      const calcHref = `${ROOT_PATH}calculators/${platform.id}-fee-calculator/`;

      return (
        `<tr class="${isSelected ? 'row-selected' : ''} ${isBest ? 'row-best' : ''}">` +
        `<td><div class="platform-cell"><a href="${calcHref}">${escapeHtml(platform.name)}</a>` +
        `<div class="platform-badges">${renderModelBadge(platform)}` +
        `${platform.sunsetNotice ? '<span class="badge badge-sunset">Sunsetting 2027</span>' : ''}` +
        `${isBest ? '<span class="badge badge-best">Lowest fee</span>' : ''}</div></div></td>` +
        `<td class="mono rate-col">${escapeHtml(platform.headlineFee || '')}</td>` +
        `<td class="num"><strong>${primaryVal}</strong></td>` +
        `<td class="num delta-neg">${formatUSD(result.totalFees)}</td>` +
        `<td class="num">${formatPct(result.effectiveRatePct)}</td>` +
        `<td class="num">${formatUSD(result.monthlyNet)}</td>` +
        `<td class="num">${formatUSD(result.annualFees)}</td>` +
        `<td class="num">${deltaHtml}</td>` +
        (onSelectPlatform
          ? `<td class="num"><button type="button" class="btn btn-sm" data-pick-platform="${escapeHtml(platform.id)}">${isSelected ? 'Active' : 'Open'}</button></td>`
          : '') +
        `</tr>`
      );
    })
    .join('');

  if (onSelectPlatform) {
    tbody.querySelectorAll('button[data-pick-platform]').forEach((btn) => {
      btn.addEventListener('click', () => onSelectPlatform(btn.dataset.pickPlatform));
    });
  }

  return sorted;
}

function bindCommonControls(els, state, sortState, onUpdate) {
  els.modeBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      state.mode = btn.dataset.modeBtn;
      if (sortState.key === 'primary') {
        sortState.dir = state.mode === 'reverse' ? 'asc' : 'desc';
      }
      onUpdate(true);
    });
  });

  if (els.amountInput) {
    els.amountInput.value = String(state.amount);
    els.amountInput.addEventListener('input', () => {
      const val = parseFloat(els.amountInput.value);
      state.amount = Number.isFinite(val) && val >= 0 ? val : 0;
      onUpdate(true);
    });
  }

  els.presetBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const val = Number(btn.dataset.preset);
      state.amount = val;
      if (els.amountInput) els.amountInput.value = String(val);
      onUpdate(true);
    });
  });

  if (els.volumeInput && els.volumeSlider) {
    els.volumeInput.value = String(state.monthlySales);
    els.volumeSlider.value = String(Math.min(500, state.monthlySales));

    els.volumeInput.addEventListener('input', () => {
      const val = Math.max(1, Math.round(Number(els.volumeInput.value) || 1));
      state.monthlySales = val;
      els.volumeSlider.value = String(Math.min(500, val));
      onUpdate(true);
    });

    els.volumeSlider.addEventListener('input', () => {
      const val = Math.max(1, Math.round(Number(els.volumeSlider.value) || 1));
      state.monthlySales = val;
      els.volumeInput.value = String(val);
      onUpdate(true);
    });
  }

  if (els.intlToggle) {
    els.intlToggle.checked = state.isInternational;
    els.intlToggle.addEventListener('change', () => {
      state.isInternational = els.intlToggle.checked;
      onUpdate(true);
    });
  }

  if (els.fxToggle) {
    els.fxToggle.checked = state.hasFx;
    els.fxToggle.addEventListener('change', () => {
      state.hasFx = els.fxToggle.checked;
      onUpdate(true);
    });
  }

  if (els.compareTable) {
    els.compareTable.querySelectorAll('[data-sort-key]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.sortKey;
        if (sortState.key === key) {
          sortState.dir = sortState.dir === 'asc' ? 'desc' : 'asc';
        } else {
          sortState.key = key;
          if (key === 'primary') sortState.dir = state.mode === 'reverse' ? 'asc' : 'desc';
          else if (key === 'monthly') sortState.dir = 'desc';
          else sortState.dir = 'asc';
        }
        onUpdate(false);
      });
    });
  }

  const filterTabs = document.querySelectorAll('[data-filter-category]');
  filterTabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      state.categoryFilter = tab.dataset.filterCategory || 'all';
      filterTabs.forEach((t) => {
        const active = t === tab;
        t.classList.toggle('active', active);
        t.setAttribute('aria-pressed', String(active));
      });
      onUpdate(false);
    });
  });

  const morOnlyCheckbox = document.getElementById('filter-mor-only');
  if (morOnlyCheckbox) {
    morOnlyCheckbox.addEventListener('change', () => {
      state.categoryFilter = morOnlyCheckbox.checked ? 'mor' : 'all';
      onUpdate(false);
    });
  }
}

function initSingleCalculator(root) {
  const byId = new Map(platforms.map((p) => [p.id, p]));
  const pageType = root.dataset.page || document.body.dataset.page || 'home';
  const defaultPlatformId =
    root.dataset.defaultPlatform || document.body.dataset.platform || 'stripe';
  const initialPlatform = byId.get(defaultPlatformId) || platforms[0];
  const parsedAmount = Number(root.dataset.defaultAmount ?? document.body.dataset.defaultAmount);
  const parsedVolume = Number(root.dataset.defaultVolume ?? document.body.dataset.defaultVolume);
  const defaultMode =
    (root.dataset.mode || document.body.dataset.mode) === 'reverse' || pageType === 'reverse'
      ? 'reverse'
      : 'takehome';

  const defaults = {
    platformId: initialPlatform.id,
    mode: defaultMode,
    amount:
      Number.isFinite(parsedAmount) && parsedAmount > 0
        ? parsedAmount
        : initialPlatform.defaultPrice || 49,
    monthlySales:
      Number.isFinite(parsedVolume) && parsedVolume >= 1 ? Math.round(parsedVolume) : 50,
    isInternational: false,
    hasFx: false,
    stripeTax: false,
    gumroadDiscover: false,
    lemonPaypal: false,
    lemonSubscription: false,
    etsyOffsiteAds: 'none',
    categoryFilter: 'all'
  };

  const state = readQueryState(defaults, byId);
  const sortState = { key: 'primary', dir: state.mode === 'reverse' ? 'asc' : 'desc' };

  const els = {
    modeBtns: root.querySelectorAll('[data-mode-btn]'),
    platformSelect: document.getElementById('platform-select'),
    amountLabel: document.getElementById('amount-label-text'),
    amountInput: document.getElementById('amount-input'),
    presetBtns: root.querySelectorAll('[data-preset]'),
    volumeInput: document.getElementById('volume-input'),
    volumeSlider: document.getElementById('volume-slider'),
    intlToggle: document.getElementById('toggle-intl'),
    intlWrap: document.getElementById('wrap-intl'),
    intlHint: document.getElementById('hint-intl'),
    fxToggle: document.getElementById('toggle-fx'),
    fxWrap: document.getElementById('wrap-fx'),
    fxHint: document.getElementById('hint-fx'),
    extrasBox: document.getElementById('platform-extras'),
    receiptPlatformName: document.getElementById('receipt-platform-name'),
    receiptPlatformMeta: document.getElementById('receipt-platform-meta'),
    kpiPrimaryLabel: document.getElementById('kpi-primary-label'),
    kpiPrimaryVal: document.getElementById('kpi-primary-val'),
    kpiPrimarySub: document.getElementById('kpi-primary-sub'),
    kpiFeeVal: document.getElementById('kpi-fee-val'),
    kpiFeeSub: document.getElementById('kpi-fee-sub'),
    kpiRateVal: document.getElementById('kpi-rate-val'),
    kpiRateSub: document.getElementById('kpi-rate-sub'),
    monthlyNetVal: document.getElementById('metric-monthly-net'),
    monthlyNetSub: document.getElementById('metric-monthly-sub'),
    annualFeesVal: document.getElementById('metric-annual-fees'),
    annualFeesSub: document.getElementById('metric-annual-sub'),
    barWrap: document.getElementById('split-bar-wrap') || document.getElementById('stacked-bar-wrap'),
    breakdownBody: document.getElementById('breakdown-tbody'),
    formulaProof: document.getElementById('formula-proof'),
    roundingHints: document.getElementById('rounding-hints'),
    gotchasBox: document.getElementById('platform-gotchas'),
    dynamicKitCta: document.getElementById('dynamic-kit-cta'),
    compareTable: document.getElementById('comparison-table'),
    csvBtn: document.getElementById('export-csv-btn')
  };

  let lastRows = [];

  function syncPlatformControls() {
    const platform = byId.get(state.platformId);
    if (!platform) return;

    if (els.platformSelect) els.platformSelect.value = platform.id;

    if (els.intlWrap && els.intlToggle && els.intlHint) {
      const hasIntl = Boolean(platform.fees.intl);
      els.intlToggle.disabled = !hasIntl;
      els.intlToggle.checked = hasIntl && state.isInternational;
      els.intlWrap.classList.toggle('toggle-disabled', !hasIntl);
      els.intlHint.textContent = hasIntl
        ? `Adds +${platform.fees.intl.ratePct}% for cross-border / international cards on ${platform.shortName}.`
        : `${platform.shortName} does not add a separate international card surcharge.`;
    }

    if (els.fxWrap && els.fxToggle && els.fxHint) {
      const hasFx = Boolean(platform.fees.fx);
      els.fxToggle.disabled = !hasFx;
      els.fxToggle.checked = hasFx && state.hasFx;
      els.fxWrap.classList.toggle('toggle-disabled', !hasFx);
      els.fxHint.textContent = hasFx
        ? `Adds +${platform.fees.fx.ratePct}% currency conversion spread on ${platform.shortName}.`
        : `${platform.shortName} does not add a separate FX surcharge in its base schedule.`;
    }

    renderExtrasControls(els.extrasBox, [platform], state, () => render(true));
  }

  function render(pushUrl = false) {
    const platform = byId.get(state.platformId);
    if (!platform) return;
    if (pushUrl) syncQueryState(state, defaults, true);

    els.modeBtns.forEach((btn) => {
      const active = btn.dataset.modeBtn === state.mode;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });

    els.presetBtns.forEach((btn) => {
      btn.classList.toggle('active', Number(btn.dataset.preset) === Number(state.amount));
    });

    if (els.amountLabel) {
      els.amountLabel.textContent =
        state.mode === 'reverse' ? 'Target Net Take-Home (USD)' : 'Gross Sale Price (USD)';
    }

    const opts = buildCalcOptions(state);
    const result =
      state.mode === 'reverse'
        ? calculateReversePrice(platform, state.amount, opts)
        : calculateTakeHome(platform, opts);

    if (els.receiptPlatformName) {
      els.receiptPlatformName.textContent = `${platform.name} Settlement Estimate`;
    }
    if (els.receiptPlatformMeta) {
      els.receiptPlatformMeta.textContent = `${platform.headlineFee} · ${platform.isMoR ? 'Merchant of Record' : platform.category}`;
    }

    if (state.mode === 'reverse') {
      if (els.kpiPrimaryLabel) els.kpiPrimaryLabel.textContent = 'Price to Charge';
      if (els.kpiPrimaryVal) els.kpiPrimaryVal.textContent = formatUSD(result.requiredGross);
      if (els.kpiPrimarySub) els.kpiPrimarySub.textContent = `Actual net kept: ${formatUSD(result.actualNet)}`;
    } else {
      if (els.kpiPrimaryLabel) els.kpiPrimaryLabel.textContent = 'Net Take-Home';
      if (els.kpiPrimaryVal) els.kpiPrimaryVal.textContent = formatUSD(result.netAmount);
      if (els.kpiPrimarySub) els.kpiPrimarySub.textContent = `Out of ${formatUSD(result.gross)} gross sale`;
    }

    if (els.kpiFeeVal) els.kpiFeeVal.textContent = formatUSD(result.totalFees);
    if (els.kpiFeeSub) {
      els.kpiFeeSub.textContent = `${platform.shortName} (${getPlatformModelLabel(platform)})`;
    }
    if (els.kpiRateVal) els.kpiRateVal.textContent = formatPct(result.effectiveRatePct);
    if (els.kpiRateSub) els.kpiRateSub.textContent = platform.headlineFee || '';

    if (els.monthlyNetVal) els.monthlyNetVal.textContent = formatUSD(result.monthlyNet);
    if (els.monthlyNetSub) {
      els.monthlyNetSub.textContent = `${state.monthlySales.toLocaleString('en-US')} sales / month`;
    }
    if (els.annualFeesVal) els.annualFeesVal.textContent = formatUSD(result.annualFees);
    if (els.annualFeesSub) {
      els.annualFeesSub.textContent = `${(state.monthlySales * 12).toLocaleString('en-US')} sales / year`;
    }

    renderSplitBar(els.barWrap, result, platform);
    renderBreakdownRows(els.breakdownBody, result, state.mode);
    renderFormulaProof(els.formulaProof, platform, opts, result, state.mode);
    renderGotchas(els.gotchasBox, platform);
    updateSingleDynamicKitCta(els.dynamicKitCta, byId, platform, result, opts, state.mode);

    if (els.roundingHints) {
      if (state.mode === 'reverse' && state.amount > 0) {
        renderRoundingHints(els.roundingHints, platform, state.amount, opts, (price) => {
          state.mode = 'takehome';
          state.amount = price;
          sortState.key = 'primary';
          sortState.dir = 'desc';
          if (els.amountInput) els.amountInput.value = String(price);
          render(true);
        });
      } else {
        els.roundingHints.hidden = true;
        els.roundingHints.innerHTML = '';
      }
    }

    lastRows = renderComparisonTable(
      els.compareTable,
      platforms,
      state,
      state.platformId,
      sortState,
      (pickedId) => {
        state.platformId = pickedId;
        syncPlatformControls();
        render(true);
      }
    );
  }

  if (els.platformSelect) {
    els.platformSelect.addEventListener('change', () => {
      state.platformId = els.platformSelect.value;
      syncPlatformControls();
      render(true);
    });
  }

  bindCommonControls(els, state, sortState, render);

  if (els.csvBtn) {
    els.csvBtn.addEventListener('click', () => {
      exportCsvRows(`takehomecalc-${state.platformId}-comparison.csv`, state, lastRows);
    });
  }

  syncPlatformControls();
  render(false);
}

function initCompareCalculator(root) {
  const byId = new Map(platforms.map((p) => [p.id, p]));
  const idA = root.dataset.platformA || document.body.dataset.compareA;
  const idB = root.dataset.platformB || document.body.dataset.compareB;
  const platA = byId.get(idA);
  const platB = byId.get(idB);
  if (!platA || !platB) return;

  const parsedAmount = Number(root.dataset.defaultAmount ?? document.body.dataset.defaultPrice);
  const parsedVolume = Number(root.dataset.defaultVolume ?? document.body.dataset.defaultVolume);

  const defaults = {
    mode: 'takehome',
    amount: Number.isFinite(parsedAmount) && parsedAmount > 0 ? parsedAmount : 49,
    monthlySales: Number.isFinite(parsedVolume) && parsedVolume >= 1 ? Math.round(parsedVolume) : 100,
    isInternational: false,
    hasFx: false,
    stripeTax: false,
    gumroadDiscover: false,
    lemonPaypal: false,
    lemonSubscription: false,
    etsyOffsiteAds: 'none',
    categoryFilter: 'all'
  };

  const state = readQueryState(defaults, null);
  const sortState = { key: 'primary', dir: state.mode === 'reverse' ? 'asc' : 'desc' };

  const els = {
    modeBtns: root.querySelectorAll('[data-mode-btn]'),
    amountLabel: document.getElementById('amount-label-text'),
    amountInput: document.getElementById('amount-input'),
    presetBtns: root.querySelectorAll('[data-preset]'),
    volumeInput: document.getElementById('volume-input'),
    volumeSlider: document.getElementById('volume-slider'),
    intlToggle: document.getElementById('toggle-intl'),
    fxToggle: document.getElementById('toggle-fx'),
    extrasBox: document.getElementById('compare-extras'),
    breakevenBar: document.getElementById('breakeven-bar'),
    summaryTitle:
      document.getElementById('compare-summary-title') || document.getElementById('winner-title'),
    summarySub:
      document.getElementById('compare-summary-sub') || document.getElementById('winner-sub'),
    summaryBadge:
      document.getElementById('compare-summary-badge') ||
      document.getElementById('winner-savings-badge'),
    cardA: document.getElementById('compare-card-a'),
    cardB: document.getElementById('compare-card-b'),
    diffBody: document.getElementById('diff-tbody'),
    dynamicKitCta: document.getElementById('dynamic-kit-cta'),
    compareTable: document.getElementById('comparison-table'),
    csvBtn: document.getElementById('export-csv-btn')
  };

  let lastPair = [];

  function renderSide(slot, platform, result, opts) {
    const primaryLabel = document.getElementById(`cmp-${slot}-primary-label`);
    const primaryVal = document.getElementById(`cmp-${slot}-primary-val`);
    const feeVal = document.getElementById(`cmp-${slot}-fee-val`);
    const rateVal = document.getElementById(`cmp-${slot}-rate-val`);
    const monthlyVal = document.getElementById(`cmp-${slot}-monthly-val`);
    const annualVal = document.getElementById(`cmp-${slot}-annual-val`);
    const barWrap = document.getElementById(`cmp-${slot}-bar`);
    const tbody = document.getElementById(`cmp-${slot}-tbody`);
    const formulaEl = document.getElementById(`cmp-${slot}-formula`);

    if (primaryLabel) {
      primaryLabel.textContent = state.mode === 'reverse' ? 'Price to Charge' : 'Net Take-Home';
    }
    if (primaryVal) {
      primaryVal.textContent = formatUSD(
        state.mode === 'reverse' ? result.requiredGross : result.netAmount
      );
    }
    if (feeVal) feeVal.textContent = formatUSD(result.totalFees);
    if (rateVal) rateVal.textContent = formatPct(result.effectiveRatePct);
    if (monthlyVal) monthlyVal.textContent = formatUSD(result.monthlyNet);
    if (annualVal) annualVal.textContent = formatUSD(result.annualFees);

    renderSplitBar(barWrap, result, platform);
    renderBreakdownRows(tbody, result, state.mode);
    renderFormulaProof(formulaEl, platform, opts, result, state.mode);
  }

  function renderDiffRows(resA, resB) {
    if (!els.diffBody) return;
    const isRev = state.mode === 'reverse';
    const primaryA = isRev ? resA.requiredGross : resA.netAmount;
    const primaryB = isRev ? resB.requiredGross : resB.netAmount;
    const rows = [
      [isRev ? 'Required list price' : 'Net take-home per sale', formatUSD(primaryA), formatUSD(primaryB), formatUSD(Math.abs(primaryA - primaryB))],
      ['Total fee per sale', formatUSD(resA.totalFees), formatUSD(resB.totalFees), formatUSD(Math.abs(resA.totalFees - resB.totalFees))],
      ['Effective fee rate', formatPct(resA.effectiveRatePct), formatPct(resB.effectiveRatePct), `${Math.abs(resA.effectiveRatePct - resB.effectiveRatePct).toFixed(2)} pp`],
      ['Monthly net revenue', formatUSD(resA.monthlyNet), formatUSD(resB.monthlyNet), formatUSD(Math.abs(resA.monthlyNet - resB.monthlyNet))],
      ['Annual platform fees', formatUSD(resA.annualFees), formatUSD(resB.annualFees), `${formatUSD(Math.abs(resA.annualFees - resB.annualFees))}/yr`]
    ];

    els.diffBody.innerHTML = rows
      .map(([label, a, b, diff]) => `<tr><td>${escapeHtml(label)}</td><td class="num">${a}</td><td class="num">${b}</td><td class="num">${diff}</td></tr>`)
      .join('');
  }

  function render(pushUrl = false) {
    if (pushUrl) syncQueryState(state, defaults, false);

    els.modeBtns.forEach((btn) => {
      const active = btn.dataset.modeBtn === state.mode;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });

    els.presetBtns.forEach((btn) => {
      btn.classList.toggle('active', Number(btn.dataset.preset) === Number(state.amount));
    });

    if (els.amountLabel) {
      els.amountLabel.textContent =
        state.mode === 'reverse' ? 'Target Net Take-Home (USD)' : 'Gross Sale Price (USD)';
    }

    const opts = buildCalcOptions(state);
    const resA =
      state.mode === 'reverse'
        ? calculateReversePrice(platA, state.amount, opts)
        : calculateTakeHome(platA, opts);
    const resB =
      state.mode === 'reverse'
        ? calculateReversePrice(platB, state.amount, opts)
        : calculateTakeHome(platB, opts);

    lastPair = [
      { platform: platA, result: resA },
      { platform: platB, result: resB }
    ];

    renderSide('a', platA, resA, opts);
    renderSide('b', platB, resB, opts);
    renderDiffRows(resA, resB);
    updateCompareDynamicKitCta(els.dynamicKitCta, platA, platB, resA, resB, state);

    const annualDiff = Math.abs(resA.annualFees - resB.annualFees);
    const perSaleDiff = Math.abs(resA.totalFees - resB.totalFees);
    const aWins = resA.annualFees < resB.annualFees && annualDiff >= 0.01;
    const bWins = resB.annualFees < resA.annualFees && annualDiff >= 0.01;

    if (els.cardA) els.cardA.classList.toggle('is-better', aWins);
    if (els.cardB) els.cardB.classList.toggle('is-better', bWins);

    if (els.summaryTitle && els.summarySub && els.summaryBadge) {
      if (annualDiff < 0.01) {
        els.summaryTitle.textContent = `${platA.name} and ${platB.name} tie on fees`;
        els.summarySub.textContent = `Both charge ${formatUSD(resA.totalFees)} per order under these settings.`;
        els.summaryBadge.textContent = '$0.00/yr diff';
      } else {
        const winner = aWins ? platA : platB;
        const loser = aWins ? platB : platA;
        els.summaryTitle.textContent = `${winner.name} saves ${formatUSD(annualDiff)}/year over ${loser.name}`;
        els.summarySub.textContent = `${formatUSD(perSaleDiff)} lower fees per sale across ${state.monthlySales.toLocaleString('en-US')} monthly orders (${(state.monthlySales * 12).toLocaleString('en-US')}/yr).`;
        els.summaryBadge.textContent = `Save ${formatUSD(annualDiff)}/yr`;
      }
    }

    if (els.breakevenBar) {
      const be = computeBreakeven(platA, platB, opts);
      const tagText = be.hasCrossover ? `Crossover ${formatUSD(be.crossoverPrice)}` : 'No crossover';
      els.breakevenBar.innerHTML =
        `<span class="breakeven-text">${escapeHtml(be.summary)}</span>` +
        `<span class="breakeven-tag">${escapeHtml(tagText)}</span>`;
    }

    renderComparisonTable(els.compareTable, platforms, state, platA.id, sortState, null);
  }

  renderExtrasControls(els.extrasBox, [platA, platB], state, () => render(true));
  bindCommonControls(els, state, sortState, render);

  if (els.csvBtn) {
    els.csvBtn.addEventListener('click', () => {
      exportCsvRows(`takehomecalc-${platA.id}-vs-${platB.id}.csv`, state, lastPair);
    });
  }

  render(false);
}

function boot() {
  initThemeToggle();
  initKitPreviewTabs();

  const calcRoot = document.getElementById('calculator-app');
  if (calcRoot) {
    initSingleCalculator(calcRoot);
    return;
  }

  const compareRoot = document.getElementById('compare-app');
  if (compareRoot) {
    initCompareCalculator(compareRoot);
  }
}

boot();
