import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  calculateTakeHome,
  calculateReversePrice,
  comparePlatforms,
  formatUSD
} from './src/calc.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.join(__dirname, 'dist');
const ASSETS_DIR = path.join(DIST_DIR, 'assets');
const FONTS_DIR = path.join(ASSETS_DIR, 'fonts');

const EXPECTED_FONTS = [
  'newsreader-latin-500-normal.woff2',
  'newsreader-latin-600-normal.woff2',
  'ibm-plex-sans-latin-400-normal.woff2',
  'ibm-plex-sans-latin-500-normal.woff2',
  'ibm-plex-sans-latin-600-normal.woff2',
  'ibm-plex-mono-latin-400-normal.woff2',
  'ibm-plex-mono-latin-500-normal.woff2'
];

const FORBIDDEN_HTML_SNIPPETS = [
  'data-prefix=',
  '&#9790;',
  '&#9728;',
  'crystal-clear',
  'rarely tells the full story',
  'revolutionize',
  'unlock',
  'seamless',
  'game-changer',
  'delve'
];

const EXPECTED_KIT_TABS = ['dashboard', 'blended', 'pl', 'migration', 'vat', 'playbook'];

async function exists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

function computeBasePath(baseUrl) {
  const pathname = new URL(baseUrl).pathname.replace(/\/+$/, '');
  return pathname ? `${pathname}/` : '/';
}

async function runCalcTests(platforms) {
  const byId = new Map(platforms.map((p) => [p.id, p]));
  let checks = 0;

  const assertNear = (actual, expected, tol = 0.001, msg = '') => {
    assert.ok(
      Math.abs(actual - expected) <= tol,
      `${msg}: expected ${expected}, got ${actual} (tol ${tol})`
    );
    checks += 1;
  };

  // Stripe
  {
    const p = byId.get('stripe');
    const base = calculateTakeHome(p, { gross: 100, monthlySales: 10 });
    assertNear(base.totalFees, 3.20, 0.001, 'Stripe base fee on $100');
    assertNear(base.netAmount, 96.80, 0.001, 'Stripe base net on $100');
    assertNear(base.monthlyNet, 968.00, 0.001, 'Stripe monthlyNet');
    assertNear(base.annualFees, 384.00, 0.001, 'Stripe annualFees');

    const full = calculateTakeHome(p, {
      gross: 100,
      isInternational: true,
      hasFx: true,
      stripeTax: true
    });
    assertNear(full.totalFees, 6.20, 0.001, 'Stripe intl+fx+tax fee on $100');
    assertNear(full.netAmount, 93.80, 0.001, 'Stripe intl+fx+tax net on $100');
  }

  // PayPal
  {
    const p = byId.get('paypal');
    const base = calculateTakeHome(p, { gross: 100 });
    assertNear(base.totalFees, 3.98, 0.001, 'PayPal base fee on $100');
    assertNear(base.netAmount, 96.02, 0.001, 'PayPal base net on $100');

    const intlFx = calculateTakeHome(p, { gross: 100, isInternational: true, hasFx: true });
    assertNear(intlFx.totalFees, 8.48, 0.001, 'PayPal cross-border + FX fee on $100');
    assertNear(intlFx.netAmount, 91.52, 0.001, 'PayPal cross-border + FX net on $100');
  }

  // Gumroad
  {
    const p = byId.get('gumroad');
    const direct = calculateTakeHome(p, { gross: 100 });
    assertNear(direct.totalFees, 13.70, 0.001, 'Gumroad direct fee on $100');
    assertNear(direct.netAmount, 86.30, 0.001, 'Gumroad direct net on $100');

    const discover = calculateTakeHome(p, { gross: 100, gumroadDiscover: true });
    assertNear(discover.totalFees, 30.00, 0.001, 'Gumroad Discover 30% flat fee on $100');
    assertNear(discover.netAmount, 70.00, 0.001, 'Gumroad Discover net on $100');
  }

  // Paddle
  {
    const p = byId.get('paddle');
    const base = calculateTakeHome(p, { gross: 100, isInternational: true, hasFx: true });
    assertNear(base.totalFees, 5.50, 0.001, 'Paddle all-in fee on $100');
    assertNear(base.netAmount, 94.50, 0.001, 'Paddle all-in net on $100');
  }

  // Polar.sh
  {
    const p = byId.get('polar');
    const base = calculateTakeHome(p, { gross: 100 });
    assertNear(base.totalFees, 4.40, 0.001, 'Polar base fee on $100');
    assertNear(base.netAmount, 95.60, 0.001, 'Polar base net on $100');

    const intl = calculateTakeHome(p, { gross: 100, isInternational: true });
    assertNear(intl.totalFees, 5.90, 0.001, 'Polar intl fee on $100');
    assertNear(intl.netAmount, 94.10, 0.001, 'Polar intl net on $100');
  }

  // Lemon Squeezy
  {
    const p = byId.get('lemonsqueezy');
    assert.ok(p.sunsetNotice && p.sunsetNotice.includes('March 31, 2027'), 'Lemon Squeezy sunsetNotice');
    checks += 1;

    const base = calculateTakeHome(p, { gross: 100 });
    assertNear(base.totalFees, 5.50, 0.001, 'Lemon Squeezy base fee on $100');

    const stacked = calculateTakeHome(p, {
      gross: 100,
      isInternational: true,
      lemonPaypal: true,
      lemonSubscription: true
    });
    assertNear(stacked.totalFees, 9.00, 0.001, 'Lemon Squeezy intl+paypal+sub fee on $100');
    assertNear(stacked.netAmount, 91.00, 0.001, 'Lemon Squeezy intl+paypal+sub net on $100');
  }

  // Etsy
  {
    const p = byId.get('etsy');
    const base = calculateTakeHome(p, { gross: 100 });
    assertNear(base.totalFees, 9.95, 0.001, 'Etsy base fee on $100');
    assertNear(base.netAmount, 90.05, 0.001, 'Etsy base net on $100');

    const ads12 = calculateTakeHome(p, { gross: 100, etsyOffsiteAds: '12' });
    assertNear(ads12.totalFees, 21.95, 0.001, 'Etsy 12% Offsite Ads fee on $100');

    const ads15 = calculateTakeHome(p, { gross: 100, etsyOffsiteAds: '15' });
    assertNear(ads15.totalFees, 24.95, 0.001, 'Etsy 15% Offsite Ads fee on $100');
  }

  // Upwork
  {
    const p = byId.get('upwork');
    const base = calculateTakeHome(p, { gross: 500 });
    assertNear(base.totalFees, 50.00, 0.001, 'Upwork 10% fee on $500');
    assertNear(base.netAmount, 450.00, 0.001, 'Upwork net on $500');
  }

  // Fiverr
  {
    const p = byId.get('fiverr');
    const base = calculateTakeHome(p, { gross: 150 });
    assertNear(base.totalFees, 30.00, 0.001, 'Fiverr 20% fee on $150');
    assertNear(base.netAmount, 120.00, 0.001, 'Fiverr net on $150');
  }

  // Zero-value edge case
  {
    const zero = calculateTakeHome(byId.get('stripe'), { gross: 0 });
    assert.equal(zero.netAmount, 0);
    assert.equal(zero.totalFees, 0);
    const revZero = calculateReversePrice(byId.get('stripe'), 0);
    assert.equal(revZero.requiredGross, 0);
    checks += 3;
  }

  // Reverse pricing across all 9 platforms within $0.02
  const testTargets = [10, 29, 49, 100, 499];
  const optionSets = [
    {},
    { isInternational: true, hasFx: true, stripeTax: true, lemonPaypal: true, lemonSubscription: true },
    { gumroadDiscover: true, etsyOffsiteAds: '12' },
    { etsyOffsiteAds: '15' }
  ];

  for (const platform of platforms) {
    for (const target of testTargets) {
      for (const opts of optionSets) {
        const rev = calculateReversePrice(platform, target, opts);
        assertNear(
          rev.actualNet,
          target,
          0.02,
          `Reverse pricing ${platform.id} target=$${target} opts=${JSON.stringify(opts)}`
        );
        const forward = calculateTakeHome(platform, { ...opts, gross: rev.requiredGross });
        assertNear(
          forward.netAmount,
          rev.actualNet,
          0.001,
          `Round-trip parity ${platform.id} target=$${target}`
        );
      }
    }
  }

  // Compare helper sorting check
  const ranked = comparePlatforms(platforms, { gross: 100, monthlySales: 10 }, 'takehome');
  assert.equal(ranked.length, 9);
  assert.equal(ranked[0].platform.id, 'stripe', 'Stripe should rank #1 for domestic $100');
  assert.equal(ranked[ranked.length - 1].platform.id, 'fiverr', 'Fiverr should rank last for domestic $100');
  checks += 3;

  return checks;
}

async function runDistTests(config, data) {
  const byId = new Map(data.platforms.map((p) => [p.id, p]));
  const reverseTargets = data.reverseTargets || [];
  const expectedHtmlFiles = [
    'index.html',
    ...data.platforms.map((p) => `calculators/${p.id}-fee-calculator/index.html`),
    ...data.comparisons.map((c) => `compare/${c.slug}/index.html`),
    ...reverseTargets.map((t) => `reverse-pricing/${t.slug}/index.html`),
    'about/index.html',
    'privacy/index.html'
  ];

  const expectedCount =
    1 + data.platforms.length + data.comparisons.length + reverseTargets.length + 2;
  assert.ok(expectedCount >= 40, `Expected at least 40 HTML pages, got ${expectedCount}`);
  assert.equal(expectedHtmlFiles.length, expectedCount, `Expected ${expectedCount} HTML pages`);

  for (const rel of expectedHtmlFiles) {
    assert.ok(await exists(path.join(DIST_DIR, rel)), `Missing expected build file: dist/${rel}`);
  }

  // Detect built baseUrl / basePath from dist/index.html canonical
  const homeHtml = await fs.readFile(path.join(DIST_DIR, 'index.html'), 'utf8');
  const homeCanonMatch = homeHtml.match(/<link\s+rel="canonical"\s+href="([^"]+)"/i);
  assert.ok(homeCanonMatch, 'Missing canonical URL in dist/index.html');
  const builtBaseUrl = (process.env.SITE_BASE_URL || homeCanonMatch[1]).replace(/\/+$/, '');
  const basePath = computeBasePath(builtBaseUrl);

  // Required top-level artifacts
  const requiredTopFiles = ['sitemap.xml', 'robots.txt', 'favicon.svg'];
  if (config.adsenseClientId && config.adsenseClientId.trim()) {
    requiredTopFiles.push('ads.txt');
  }
  for (const rel of requiredTopFiles) {
    assert.ok(await exists(path.join(DIST_DIR, rel)), `Missing required build artifact: dist/${rel}`);
  }

  // Hashed CSS/JS assets & absence of raw unbundled files
  const assetEntries = await fs.readdir(ASSETS_DIR);
  const cssFiles = assetEntries.filter((f) => /^styles\.[0-9a-f]{8}\.css$/.test(f));
  const jsFiles = assetEntries.filter((f) => /^app\.[0-9a-f]{8}\.js$/.test(f));
  assert.equal(cssFiles.length, 1, `Expected exactly 1 hashed styles.<hash>.css, found: ${cssFiles.join(', ')}`);
  assert.equal(jsFiles.length, 1, `Expected exactly 1 hashed app.<hash>.js, found: ${jsFiles.join(', ')}`);

  for (const forbiddenRaw of ['styles.css', 'app.js', 'calc.mjs', 'platforms.json', 'config.json']) {
    assert.ok(
      !assetEntries.includes(forbiddenRaw),
      `Unbundled raw asset leaked into dist/assets/: ${forbiddenRaw}`
    );
  }

  // Verify 7 self-hosted WOFF2 fonts
  for (const fontFile of EXPECTED_FONTS) {
    assert.ok(
      await exists(path.join(FONTS_DIR, fontFile)),
      `Missing self-hosted font: dist/assets/fonts/${fontFile}`
    );
  }

  // Verify production CSS and JS are minified and contain zero /* comments
  const cssText = await fs.readFile(path.join(ASSETS_DIR, cssFiles[0]), 'utf8');
  const jsText = await fs.readFile(path.join(ASSETS_DIR, jsFiles[0]), 'utf8');
  assert.ok(cssText.length > 1000, 'Built CSS is unexpectedly small');
  assert.ok(jsText.length > 1000, 'Built JS is unexpectedly small');
  assert.ok(!cssText.includes('/*'), `Production CSS ${cssFiles[0]} contains /* comment`);
  assert.ok(!jsText.includes('/*'), `Production JS ${jsFiles[0]} contains /* comment`);

  // Verify all url(...) references inside built CSS resolve to real files
  const cssUrlMatches = [...cssText.matchAll(/url\((['"]?)([^'")]+)\1\)/g)];
  assert.ok(cssUrlMatches.length >= EXPECTED_FONTS.length, 'Expected font url() rules in built CSS');
  for (const m of cssUrlMatches) {
    const rawUrl = m[2].trim();
    if (rawUrl.startsWith('data:') || rawUrl.startsWith('http://') || rawUrl.startsWith('https://')) {
      continue;
    }
    const resolvedFont = path.resolve(ASSETS_DIR, rawUrl);
    assert.ok(resolvedFont.startsWith(DIST_DIR), `CSS url(${rawUrl}) escapes dist/`);
    assert.ok(await exists(resolvedFont), `Broken CSS asset reference: ${rawUrl}`);
  }

  const seenTitles = new Set();
  const seenDescs = new Set();
  const inboundCounts = new Map(expectedHtmlFiles.map((f) => [f, 0]));
  const allSourceUrls = data.platforms.map((p) => p.sourceUrl).filter(Boolean);
  let totalLinksChecked = 0;
  let totalJsonLdBlocks = 0;
  let htmlMathChecks = 0;
  let qualityChecks = 0;

  for (const rel of expectedHtmlFiles) {
    const fullPath = path.join(DIST_DIR, rel);
    const html = await fs.readFile(fullPath, 'utf8');

    // Anti-AI and clean production HTML assertions
    for (const snippet of FORBIDDEN_HTML_SNIPPETS) {
      assert.ok(
        !html.toLowerCase().includes(snippet.toLowerCase()),
        `Forbidden string "${snippet}" found in ${rel}`
      );
      qualityChecks += 1;
    }

    // Calculator pages must include formula-proof, official source link, dynamic kit CTA, and 6-tab pricing kit preview
    const isCalculatorPage = rel !== 'about/index.html' && rel !== 'privacy/index.html';
    assert.ok(html.includes('Pricing Kit ($7)'), `Missing top nav Pricing Kit ($7) link in ${rel}`);
    qualityChecks += 1;

    if (isCalculatorPage) {
      assert.ok(html.includes('formula-proof'), `Missing formula-proof block in ${rel}`);
      assert.ok(
        allSourceUrls.some((url) => html.includes(url)),
        `Missing official pricing source link in ${rel}`
      );
      assert.ok(html.includes('id="dynamic-kit-cta"'), `Missing #dynamic-kit-cta block in ${rel}`);
      assert.ok(html.includes('id="pricing-kit"'), `Missing #pricing-kit section in ${rel}`);
      for (const tabKey of EXPECTED_KIT_TABS) {
        assert.ok(
          html.includes(`data-kit-tab="${tabKey}"`) && html.includes(`data-kit-panel="${tabKey}"`),
          `Missing interactive preview tab "${tabKey}" in ${rel}`
        );
      }
      if (config.productUrl && config.productUrl.trim()) {
        assert.ok(
          html.includes(`href="${config.productUrl.trim()}"`),
          `Missing Ko-fi productUrl link (${config.productUrl.trim()}) in ${rel}`
        );
      }
      qualityChecks += 4 + EXPECTED_KIT_TABS.length;
    }

    // <title>
    const titleMatch = html.match(/<title>([^<]+)<\/title>/i);
    assert.ok(titleMatch && titleMatch[1].trim().length > 5, `Missing/empty <title> in ${rel}`);
    const title = titleMatch[1].trim();
    assert.ok(!seenTitles.has(title), `Duplicate <title> "${title}" in ${rel}`);
    seenTitles.add(title);

    // <meta name="description">
    const descMatch = html.match(/<meta\s+name="description"\s+content="([^"]+)"/i);
    assert.ok(descMatch && descMatch[1].trim().length > 20, `Missing/short meta description in ${rel}`);
    const desc = descMatch[1].trim();
    assert.ok(!seenDescs.has(desc), `Duplicate meta description in ${rel}`);
    seenDescs.add(desc);

    // canonical, favicon, & Open Graph
    assert.ok(/<link\s+rel="canonical"\s+href="https?:\/\/[^"]+"/i.test(html), `Missing canonical in ${rel}`);
    assert.ok(html.includes(`href="${basePath}favicon.svg"`), `Missing favicon link in ${rel}`);
    assert.ok(/<meta\s+property="og:title"\s+content="[^"]+"/i.test(html), `Missing og:title in ${rel}`);
    assert.ok(/<meta\s+property="og:description"\s+content="[^"]+"/i.test(html), `Missing og:description in ${rel}`);
    assert.ok(/<meta\s+property="og:url"\s+content="https?:\/\/[^"]+"/i.test(html), `Missing og:url in ${rel}`);

    // JSON-LD parsing
    const ldMatches = [...html.matchAll(/<script\s+type="application\/ld\+json">([\s\S]*?)<\/script>/gi)];
    assert.ok(ldMatches.length >= 1, `Missing JSON-LD script in ${rel}`);
    for (const m of ldMatches) {
      let parsed;
      try {
        parsed = JSON.parse(m[1]);
      } catch (err) {
        assert.fail(`Invalid JSON-LD in ${rel}: ${err.message}`);
      }
      assert.equal(parsed['@context'], 'https://schema.org', `Unexpected JSON-LD @context in ${rel}`);
      assert.ok(
        Array.isArray(parsed['@graph']) && parsed['@graph'].length >= 2,
        `Expected @graph with at least 2 nodes in ${rel}`
      );
      if (rel.startsWith('reverse-pricing/')) {
        const types = new Set(parsed['@graph'].map((n) => n['@type']));
        assert.ok(types.has('WebPage'), `Missing WebPage JSON-LD in ${rel}`);
        assert.ok(types.has('FAQPage'), `Missing FAQPage JSON-LD in ${rel}`);
        assert.ok(types.has('BreadcrumbList'), `Missing BreadcrumbList JSON-LD in ${rel}`);
      }
      totalJsonLdBlocks += 1;
    }

    // AdSense hidden when adsenseClientId is empty
    if (!config.adsenseClientId) {
      assert.ok(!html.includes('adsbygoogle'), `AdSense slot leaked into ${rel} while adsenseClientId is empty`);
    }

    // Internal href and src resolution (supports root-relative basePath and relative paths)
    const pageDir = path.dirname(fullPath);
    const attrMatches = [...html.matchAll(/\b(?:href|src)="([^"]+)"/gi)];
    for (const m of attrMatches) {
      const target = m[1].trim();
      if (
        !target ||
        target.startsWith('http://') ||
        target.startsWith('https://') ||
        target.startsWith('mailto:') ||
        target.startsWith('#') ||
        target.startsWith('data:') ||
        target.startsWith('javascript:')
      ) {
        continue;
      }

      const cleanTarget = target.split('#')[0].split('?')[0];
      if (!cleanTarget) continue;

      let resolved;
      if (cleanTarget.startsWith('/')) {
        assert.ok(
          cleanTarget.startsWith(basePath),
          `Root-relative link "${target}" in ${rel} does not start with expected basePath "${basePath}"`
        );
        const relFromDist = cleanTarget.slice(basePath.length);
        resolved = path.resolve(DIST_DIR, relFromDist || 'index.html');
        if (cleanTarget.endsWith('/')) {
          resolved = path.join(DIST_DIR, relFromDist, 'index.html');
        }
      } else {
        resolved = path.resolve(pageDir, cleanTarget);
        if (cleanTarget.endsWith('/') || cleanTarget === '.' || cleanTarget === '..') {
          resolved = path.join(resolved, 'index.html');
        }
      }

      assert.ok(resolved.startsWith(DIST_DIR), `Internal link "${target}" in ${rel} escapes dist/`);

      let found = await exists(resolved);
      if (!found) {
        const idxFallback = path.join(resolved, 'index.html');
        if (await exists(idxFallback)) {
          resolved = idxFallback;
          found = true;
        }
      }
      assert.ok(
        found,
        `Broken internal link "${target}" in ${rel} (resolved to ${path.relative(DIST_DIR, resolved)})`
      );

      const relTarget = path.relative(DIST_DIR, resolved).split(path.sep).join('/');
      if (relTarget !== rel && inboundCounts.has(relTarget)) {
        inboundCounts.set(relTarget, inboundCounts.get(relTarget) + 1);
      }

      totalLinksChecked += 1;
    }
  }

  // Zero orphan pages check
  const orphans = [...inboundCounts.entries()]
    .filter(([page, count]) => page !== 'index.html' && count === 0)
    .map(([page]) => page);
  assert.equal(orphans.length, 0, `Orphan pages with 0 inbound links: ${orphans.join(', ')}`);

  // Verify comparison page SSR math against calc.mjs
  for (const cmp of data.comparisons) {
    const rel = `compare/${cmp.slug}/index.html`;
    const html = await fs.readFile(path.join(DIST_DIR, rel), 'utf8');
    const platA = byId.get(cmp.a);
    const platB = byId.get(cmp.b);
    const resA = calculateTakeHome(platA, { gross: cmp.defaultPrice, monthlySales: cmp.defaultVolume });
    const resB = calculateTakeHome(platB, { gross: cmp.defaultPrice, monthlySales: cmp.defaultVolume });
    assert.ok(
      html.includes(formatUSD(resA.netAmount)),
      `Comparison page ${rel} missing expected ${platA.id} net ${formatUSD(resA.netAmount)}`
    );
    assert.ok(
      html.includes(formatUSD(resB.netAmount)),
      `Comparison page ${rel} missing expected ${platB.id} net ${formatUSD(resB.netAmount)}`
    );
    if (cmp.a === 'lemonsqueezy' || cmp.b === 'lemonsqueezy') {
      assert.ok(html.includes('March 31, 2027'), `Comparison page ${rel} missing March 31, 2027 sunset notice`);
    }
    htmlMathChecks += 2;
  }

  // Verify reverse-pricing page SSR math & reverse mode hydration attributes against calc.mjs
  for (const rt of reverseTargets) {
    const rel = `reverse-pricing/${rt.slug}/index.html`;
    const html = await fs.readFile(path.join(DIST_DIR, rel), 'utf8');
    const activePlatform = byId.get(rt.focusPlatform || rt.defaultPlatform || 'stripe');
    const focusRev = calculateReversePrice(activePlatform, rt.targetNet, {
      monthlySales: rt.defaultVolume
    });
    const cheapest = comparePlatforms(
      data.platforms,
      { targetNet: rt.targetNet, monthlySales: rt.defaultVolume },
      'reverse'
    )[0];
    assert.ok(
      html.includes('data-page="reverse"') && html.includes('data-mode="reverse"'),
      `Reverse page ${rel} missing reverse mode hydration attributes`
    );
    assert.ok(
      html.includes(`data-default-amount="${rt.targetNet}"`),
      `Reverse page ${rel} missing data-default-amount="${rt.targetNet}"`
    );
    assert.ok(
      html.includes(formatUSD(focusRev.requiredGross)),
      `Reverse page ${rel} missing expected requiredGross ${formatUSD(focusRev.requiredGross)}`
    );
    assert.ok(
      html.includes(formatUSD(cheapest.result.requiredGross)),
      `Reverse page ${rel} missing expected cheapest requiredGross ${formatUSD(cheapest.result.requiredGross)}`
    );
    htmlMathChecks += 4;
  }

  // Verify Lemon Squeezy 2027 sunset notice on home + Lemon Squeezy page
  assert.ok(homeHtml.includes('March 31, 2027'), 'Home page missing Lemon Squeezy March 31, 2027 sunset notice');
  const lsHtml = await fs.readFile(
    path.join(DIST_DIR, 'calculators/lemonsqueezy-fee-calculator/index.html'),
    'utf8'
  );
  assert.ok(lsHtml.includes('March 31, 2027'), 'Lemon Squeezy page missing March 31, 2027 sunset notice');

  // Verify sitemap.xml & robots.txt
  const sitemap = await fs.readFile(path.join(DIST_DIR, 'sitemap.xml'), 'utf8');
  const locCount = (sitemap.match(/<loc>/g) || []).length;
  assert.equal(
    locCount,
    expectedHtmlFiles.length,
    `Expected ${expectedHtmlFiles.length} <loc> entries in sitemap.xml, found ${locCount}`
  );
  for (const rel of expectedHtmlFiles) {
    const route = rel === 'index.html' ? '' : rel.replace(/\/index\.html$/, '/');
    assert.ok(sitemap.includes(`/${route}</loc>`), `sitemap.xml missing route /${route}`);
  }

  const robots = await fs.readFile(path.join(DIST_DIR, 'robots.txt'), 'utf8');
  assert.ok(robots.includes('Sitemap:') && robots.includes('/sitemap.xml'), 'robots.txt missing Sitemap directive');

  // Verify launch kit deliverables & SSOT alignment
  const launchDir = path.join(__dirname, 'launch');
  const expectedLaunchFiles = [
    'build_pricing_kit.py',
    'TakeHomeCalc-2026-Pricing-Migration-Kit.xlsx',
    '2026-Platform-Migration-Pricing-Playbook.md',
    'TakeHomeCalc-2026-Pricing-Migration-Kit.zip',
    'creator-pricing-matrix-2026.csv',
    'PRODUCT_PAGE_COPY.md'
  ];
  for (const lf of expectedLaunchFiles) {
    assert.ok(await exists(path.join(launchDir, lf)), `Missing launch deliverable: launch/${lf}`);
    qualityChecks += 1;
  }

  const polarPlatform = byId.get('polar');
  const polarBaseRate = `${polarPlatform.fees.base[0].ratePct.toFixed(2)}%`;
  const polarBaseFixed = polarPlatform.fees.base[0].fixed.toFixed(2);
  const csvText = await fs.readFile(path.join(launchDir, 'creator-pricing-matrix-2026.csv'), 'utf8');
  assert.ok(
    csvText.includes(`Polar.sh (Standard MoR),Merchant of Record,${polarBaseRate},${polarBaseFixed}`),
    `SSOT mismatch: launch CSV Polar.sh rate does not match platforms.json (${polarBaseRate} + $${polarBaseFixed})`
  );
  qualityChecks += 1;

  for (const docFile of ['2026-Platform-Migration-Pricing-Playbook.md', 'PRODUCT_PAGE_COPY.md']) {
    const docText = await fs.readFile(path.join(launchDir, docFile), 'utf8');
    for (const cliché of ['revolutionize', 'unlock', 'seamless', 'game-changer', 'delve']) {
      assert.ok(
        !docText.toLowerCase().includes(cliché),
        `Forbidden AI cliché "${cliché}" found in launch/${docFile}`
      );
      qualityChecks += 1;
    }
  }

  return {
    basePath,
    cssFile: cssFiles[0],
    jsFile: jsFiles[0],
    cssBytes: Buffer.byteLength(cssText, 'utf8'),
    jsBytes: Buffer.byteLength(jsText, 'utf8'),
    htmlPagesVerified: expectedHtmlFiles.length,
    totalJsonLdBlocks,
    totalLinksChecked,
    htmlMathChecks,
    qualityChecks,
    sitemapUrls: locCount
  };
}

async function main() {
  const config = JSON.parse(await fs.readFile(path.join(__dirname, 'config.json'), 'utf8'));
  const data = JSON.parse(await fs.readFile(path.join(__dirname, 'data/platforms.json'), 'utf8'));

  assert.equal(data.platforms.length, 9, 'Expected 9 platforms in data/platforms.json');
  assert.ok(data.comparisons.length >= 16, `Expected at least 16 comparison pairs, found ${data.comparisons.length}`);
  assert.ok((data.reverseTargets || []).length >= 10, `Expected at least 10 reverse-pricing targets, found ${(data.reverseTargets || []).length}`);

  const calcChecks = await runCalcTests(data.platforms);
  const distSummary = await runDistTests(config, data);

  console.log('TakeHomeCalc Verification PASSED');
  console.log(`- Base path verified: ${distSummary.basePath}`);
  console.log(`- Calc assertions passed: ${calcChecks} (all 9 platforms forward + reverse <= $0.02 + toggles)`);
  console.log(`- HTML pages verified: ${distSummary.htmlPagesVerified} (0 orphan pages)`);
  console.log(`- SSR math assertions passed: ${distSummary.htmlMathChecks} (comparisons + reverse-pricing pages)`);
  console.log(`- Quality & anti-AI checks passed: ${distSummary.qualityChecks}`);
  console.log(`- Hashed bundles: ${distSummary.cssFile} (${distSummary.cssBytes} B), ${distSummary.jsFile} (${distSummary.jsBytes} B)`);
  console.log(`- JSON-LD blocks validated: ${distSummary.totalJsonLdBlocks}`);
  console.log(`- Internal links/assets resolved: ${distSummary.totalLinksChecked}`);
  console.log(`- Sitemap URLs verified: ${distSummary.sitemapUrls}`);
}

main().catch((err) => {
  console.error('TakeHomeCalc Verification FAILED:', err.message);
  process.exit(1);
});
