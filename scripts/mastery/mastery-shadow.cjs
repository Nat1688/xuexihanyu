#!/usr/bin/env node
/**
 * M5 — mastery rule v1 vs v2 SHADOW evaluation (operator tool, read-only).
 *
 * Reads every learning event inside a READ ONLY transaction, folds each
 * (actor, item) pair under rule v1 and rule v2 with the production reducers
 * (compiled `apps/api/dist`), and prints / writes an aggregate report. It never
 * writes `mastery_projections` and never touches `learning_events`.
 *
 * Approved data sources only: synthetic databases or an Owner-approved,
 * anonymized staging copy. Production is NEVER a target. The script refuses any
 * non-local host unless SHADOW_CONFIRM=OWNER_APPROVED_STAGING_COPY is set, and the
 * report contains counts only (no learner ids, no content).
 *
 * Usage:
 *   npm run build
 *   SHADOW_DATABASE_URL=postgresql://user@127.0.0.1:5432/db node scripts/mastery/mastery-shadow.cjs [out.json]
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const { classifyUrl, safeTarget } = require('../db/db-url.cjs');

const API_ROOT = path.resolve(__dirname, '../../apps/api');
const STAGING_CONFIRM = 'OWNER_APPROVED_STAGING_COPY';

function fail(message) {
  console.error(`mastery-shadow: ${message}`);
  process.exit(2);
}

async function main() {
  const raw = process.env.SHADOW_DATABASE_URL;
  let target;
  try {
    target = classifyUrl(raw);
  } catch (error) {
    fail(error.message);
  }
  if (!target.isLocal && process.env.SHADOW_CONFIRM !== STAGING_CONFIRM) {
    fail(`refusing non-local target ${safeTarget(raw)} without SHADOW_CONFIRM=${STAGING_CONFIRM}`);
  }

  const distFile = (p) => path.join(API_ROOT, 'dist/src/modules', p);
  if (!fs.existsSync(distFile('mastery/application/mastery-shadow.js'))) {
    fail('compiled API not found; run `npm run build` first');
  }
  const { PrismaClient } = require(require.resolve('@prisma/client', { paths: [API_ROOT] }));
  const { evaluateShadow } = require(distFile('mastery/application/mastery-shadow.js'));
  const { PrismaMasteryEventReader } = require(
    distFile('mastery/infrastructure/prisma-mastery-event.reader.js'),
  );

  const prisma = new PrismaClient({ datasources: { db: { url: raw } } });
  const started = process.hrtime.bigint();
  const rssBefore = process.memoryUsage().rss;
  try {
    const events = await prisma.$transaction(
      async (tx) => {
        await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
        return new PrismaMasteryEventReader(tx).listAll();
      },
      { maxWait: 10_000, timeout: 600_000 },
    );
    const recomputedAt = new Date();
    const report = evaluateShadow(events, recomputedAt);
    const output = {
      generatedAt: recomputedAt.toISOString(),
      target: safeTarget(raw),
      events: events.length,
      runtimeMs: Number(process.hrtime.bigint() - started) / 1e6,
      rssDeltaMb: +((process.memoryUsage().rss - rssBefore) / 2 ** 20).toFixed(1),
      acceptance: {
        legacyEquivalence: report.legacyDifferences === 0 ? 'PASS' : 'FAIL',
      },
      report,
    };
    const text = JSON.stringify(output, null, 2);
    if (process.argv[2]) fs.writeFileSync(process.argv[2], `${text}\n`);
    console.log(text);
    if (report.legacyDifferences !== 0) process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(`mastery-shadow: ${error && error.message ? error.message : 'failed'}`);
  process.exit(1);
});
