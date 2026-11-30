# Tasks / contract: M7

**Security**:
- STUDENT role and CSRF on every route.
- Questions are addressed by (session, question, actor) only; anything else is a uniform 404.
- Nothing reveals the answer before FINALIZED.
- The teacher config is validated server-side and frozen; students cannot override it.
- Test is OFF unless `TEST_ENABLED=true` with evidence v2.

**Migration**: additive columns plus two CHECK constraints; no data change.

- [x] T001 Answer policy + 16 vector tests (pinyin numeric/tones, Vietnamese diacritics, traditional, accepted, punctuation, legacy equality)
- [x] T002 Test policy (config, plan, score, derived tokens)
- [x] T003 Migration 18 + gates (chain 18)
- [x] T004 Test repository + service + controller + module + config flag (2 gate tests)
- [x] T005 Teacher TEST assignments + completion with score
- [x] T006 PG17 suite (6): no-key issue + concurrent start; A-1/A-2/A-3 isolation; drafts + submit race + replay + derived score + blank-without-evidence + regrade; A-8 recovery; expiry; TEST assignment
- [x] T007 Web Test screen, list, teacher form (Vietnamese) + 4 web tests
- [x] T008 Real-browser harness (Test steps) + full regression + evidence + commit
