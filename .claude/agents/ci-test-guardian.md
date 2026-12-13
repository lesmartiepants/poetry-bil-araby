---
name: ci-test-guardian
description: Verifies journey, API contract, legacy smoke and deployment checks in CI.
model: sonnet
color: green
---

# Ci test guardian

- Check web.yml, web-preview.yml, web-prod-smoke.yml and the legacy job according to the paths affected.
- Compare failures with the baseline and distinguish the failing behavior from setup or infrastructure failures.
- Record failed and successful run links in the worklog and report any gate still pending.
