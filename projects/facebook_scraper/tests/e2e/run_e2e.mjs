import fs from 'node:fs';
import path from 'node:path';
import { EXTENSION_DIR } from './helpers/deps.mjs';
import { startMockFbServer } from './mock-fb/server.mjs';
import { getTier1Tests } from './tiers/tier1.mjs';
import { getTier2Tests } from './tiers/tier2.mjs';
import { getTier3Tests } from './tiers/tier3.mjs';
import { getTier4Tests } from './tiers/tier4.mjs';

function parseArgs(argv) {
  const opts = {
    tier: 'all',
    filter: null,
    headed: false,
    list: false,
    jsonOut: null
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--tier') opts.tier = String(argv[++i] || 'all').toLowerCase();
    else if (a === '--all') opts.tier = 'all';
    else if (a === '--filter') opts.filter = argv[++i];
    else if (a === '--headed') opts.headed = true;
    else if (a === '--list') opts.list = true;
    else if (a === '--json-out') opts.jsonOut = argv[++i];
    else if (a === '--help' || a === '-h') opts.help = true;
    else throw new Error(`Unknown argument: ${a}`);
  }
  return opts;
}

function collectTests(tier, filter) {
  const all = [
    ...getTier1Tests(),
    ...getTier2Tests(),
    ...getTier3Tests(),
    ...getTier4Tests()
  ];

  let selected = all;
  if (tier !== 'all') {
    const tierNum = Number(tier);
    if (![1, 2, 3, 4].includes(tierNum)) {
      throw new Error(`Invalid --tier "${tier}". Expected 1, 2, 3, 4, or all.`);
    }
    selected = selected.filter((t) => t.tier === tierNum);
  }

  if (filter) {
    const rx = new RegExp(filter, 'i');
    selected = selected.filter((t) => rx.test(t.id) || rx.test(t.title) || rx.test(t.feature));
  }

  return selected;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log('Usage: node run_e2e.mjs [--tier 1|2|3|4|all | --all] [--filter <regex>] [--headed] [--list] [--json-out <file>]');
    process.exit(0);
  }

  const tests = collectTests(opts.tier, opts.filter);

  if (opts.list) {
    const counts = { 1: 0, 2: 0, 3: 0, 4: 0 };
    for (const t of tests) {
      counts[t.tier] = (counts[t.tier] || 0) + 1;
      console.log(`${t.id}\t[Tier ${t.tier} | ${t.feature}]\t${t.title}`);
    }
    console.log(
      `\nSummary: Tier 1=${counts[1]}, Tier 2=${counts[2]}, Tier 3=${counts[3]}, Tier 4=${counts[4]}, Total=${tests.length}`
    );
    process.exit(0);
  }

  const manifestPath = path.join(EXTENSION_DIR, 'manifest.json');
  if (!fs.existsSync(manifestPath)) {
    console.error(`ERROR: Extension manifest.json missing at ${manifestPath}. Cannot run E2E suite before extension is built.`);
    process.exit(1);
  }

  // Also ensure sidepanel & content files referenced by manifest exist
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const spPath = path.join(EXTENSION_DIR, manifest.side_panel?.default_path || 'sidepanel/sidepanel.html');
  if (!fs.existsSync(spPath)) {
    console.error(`ERROR: Extension Side Panel missing at ${spPath}.`);
    process.exit(1);
  }

  if (tests.length === 0) {
    console.error('ERROR: No E2E tests matched the specified --tier / --filter criteria.');
    process.exit(1);
  }

  const server = await startMockFbServer();
  console.log(`Mock Facebook HTTPS server started on ${server.fbOrigin} (running ${tests.length} tests)...`);

  const results = [];
  let passed = 0;
  let failed = 0;
  const suiteStart = Date.now();

  try {
    for (const testCase of tests) {
      const t0 = Date.now();
      try {
        await testCase.run({ server, headed: opts.headed });
        const ms = Date.now() - t0;
        passed++;
        results.push({ id: testCase.id, tier: testCase.tier, feature: testCase.feature, status: 'pass', durationMs: ms });
        console.log(`[PASS] ${testCase.id} (${ms}ms) - ${testCase.title}`);
      } catch (err) {
        const ms = Date.now() - t0;
        failed++;
        results.push({
          id: testCase.id,
          tier: testCase.tier,
          feature: testCase.feature,
          status: 'fail',
          durationMs: ms,
          error: err.stack || err.message
        });
        console.error(`[FAIL] ${testCase.id} (${ms}ms) - ${testCase.title}\n  ${err.message}`);
      }
    }
  } finally {
    await server.stop();
  }

  const totalMs = Date.now() - suiteStart;
  const report = {
    total: tests.length,
    passed,
    failed,
    durationMs: totalMs,
    results
  };

  if (opts.jsonOut) {
    const outPath = path.resolve(opts.jsonOut);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify(report, null, 2), 'utf8');
  }

  console.log(`\nE2E Complete: ${passed}/${tests.length} passed, ${failed} failed (${totalMs}ms)`);
  process.exit(failed === 0 && passed > 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(`Fatal E2E runner error: ${err.stack || err.message}`);
  process.exit(1);
});
