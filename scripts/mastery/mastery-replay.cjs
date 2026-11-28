#!/usr/bin/env node
/**
 * M9 — per-actor mastery replay (operator tool) for switching or rolling back the
 * mastery rule version (approved spec: never the global rebuild).
 *
 * For every actor with learning evidence, it re-derives that actor's projections
 * from the complete ordered evidence UNDER THE SAME ADVISORY LOCK as live
 * submissions (`MasteryService.replay`). Events are never modified.
 *
 * Safety:
 *   - DRY RUN by default: it counts actors and touches nothing.
 *   - Writing requires `--apply` AND `REPLAY_CONFIRM=APPLY_MASTERY_REPLAY`.
 *   - `--rule=1|2` is mandatory and must match the API's MASTERY_RULE_VERSION.
 *   - A non-local database also requires `REPLAY_TARGET_CONFIRM=OWNER_APPROVED_TARGET`.
 *   - Output contains counts only.
 *
 * Usage:
 *   npm run build
 *   REPLAY_DATABASE_URL=... node scripts/mastery/mastery-replay.cjs --rule=2 [--apply]
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const { classifyUrl, safeTarget } = require('../db/db-url.cjs');

const API_ROOT = path.resolve(__dirname, '../../apps/api');

function fail(message) {
  console.error(`mastery-replay: ${message}`);
  process.exit(2);
}

async function main() {
  const args = process.argv.slice(2);
  const ruleArg = args.find((a) => a.startsWith('--rule='));
  const apply = args.includes('--apply');
  if (args.some((a) => a !== '--apply' && !a.startsWith('--rule='))) fail('unknown argument');
  const rule = ruleArg ? Number(ruleArg.slice('--rule='.length)) : NaN;
  if (rule !== 1 && rule !== 2) fail('--rule=1 or --rule=2 is required');

  const raw = process.env.REPLAY_DATABASE_URL;
  let target;
  try {
    target = classifyUrl(raw);
  } catch (error) {
    fail(error.message);
  }
  if (!target.isLocal && process.env.REPLAY_TARGET_CONFIRM !== 'OWNER_APPROVED_TARGET') {
    fail(`refusing non-local target ${safeTarget(raw)} without REPLAY_TARGET_CONFIRM`);
  }
  if (apply && process.env.REPLAY_CONFIRM !== 'APPLY_MASTERY_REPLAY') {
    fail('--apply requires REPLAY_CONFIRM=APPLY_MASTERY_REPLAY');
  }
  const dist = (p) => path.join(API_ROOT, 'dist/src/modules', p);
  if (!fs.existsSync(dist('mastery/application/mastery-service.js'))) {
    fail('compiled API not found; run `npm run build` first');
  }
  const { PrismaClient } = require(require.resolve('@prisma/client', { paths: [API_ROOT] }));
  const { MasteryService } = require(dist('mastery/application/mastery-service.js'));
  const { PrismaMasteryEventReader } = require(
    dist('mastery/infrastructure/prisma-mastery-event.reader.js'),
  );
  const { PrismaMasteryProjectionRepository } = require(
    dist('mastery/infrastructure/prisma-mastery-projection.repository.js'),
  );
  const { PrismaMasteryDerivationLock } = require(
    dist('mastery/infrastructure/prisma-mastery-derivation.lock.js'),
  );

  const prisma = new PrismaClient({ datasources: { db: { url: raw } } });
  try {
    const actors = await prisma.user.findMany({
      where: { learningEvents: { some: {} } },
      select: { publicId: true },
      orderBy: { publicId: 'asc' },
    });
    if (!apply) {
      console.log(
        JSON.stringify({ mode: 'dry-run', target: safeTarget(raw), rule, actors: actors.length }),
      );
      return;
    }
    const service = new MasteryService({
      events: new PrismaMasteryEventReader(prisma),
      projections: new PrismaMasteryProjectionRepository(prisma),
      lock: new PrismaMasteryDerivationLock(prisma),
      ruleVersion: rule,
    });
    const started = Date.now();
    let projections = 0;
    let failed = 0;
    for (const actor of actors) {
      try {
        projections += (await service.replay(actor.publicId, new Date())).length;
      } catch {
        failed += 1; // continue; a re-run is idempotent
      }
    }
    console.log(
      JSON.stringify({
        mode: 'apply',
        target: safeTarget(raw),
        rule,
        actors: actors.length,
        projections,
        failed,
        ms: Date.now() - started,
      }),
    );
    if (failed) process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(`mastery-replay: ${error && error.message ? error.message : 'failed'}`);
  process.exit(1);
});
