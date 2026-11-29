#!/usr/bin/env node
// Fail on every high/critical advisory in the locked production dependency tree.
const { spawnSync } = require('node:child_process');
const result = spawnSync('pnpm', ['audit', '--prod', '--json'], { encoding: 'utf8', maxBuffer: 12 * 1024 * 1024, timeout: 120000 });
if (result.error) throw result.error;
let report;
try { report = JSON.parse(result.stdout); } catch { throw new Error(`pnpm audit returned no valid report: ${result.stderr || result.stdout}`); }
if (report.error || !report.advisories || !report.metadata?.vulnerabilities) {
  throw new Error(`pnpm audit unavailable: ${report.error?.message || 'missing advisory data'}`);
}
const serious = Object.values(report.advisories).filter((item) => ['high', 'critical'].includes(item.severity));
for (const item of serious) process.stdout.write(`${item.severity.toUpperCase()} ${item.github_advisory_id} ${item.module_name}\n`);
if (serious.length) process.exitCode = 1;
else process.stdout.write('No high or critical production advisories.\n');
