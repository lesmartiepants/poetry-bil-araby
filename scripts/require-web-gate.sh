#!/usr/bin/env bash
# Adds a "required status checks" rule to the `main` ruleset: PRs into main need the
# "Required (web)" check (web.yml's gate job) to pass before they can merge.
#
# Run once, by a repo admin, after the gate job is on main and green:
#   scripts/require-web-gate.sh            # show what would change
#   scripts/require-web-gate.sh --apply    # change the ruleset
# Undo: GitHub > Settings > Rules > Rulesets > "main protext" > remove "Require status checks to pass".
# Admins can still bypass in an emergency if the ruleset's bypass list allows it.
set -euo pipefail
REPO="${REPO:-lesmartiepants/poetry-bil-araby}"
CHECKS='["Required (web)"]'   # later, after ~a week of clean runs: add "Preview checks (routes + read-only journeys)"
ACTIONS_APP_ID=15368           # GitHub Actions: only checks reported by Actions satisfy the rule

id=$(gh api "repos/$REPO/rulesets" --jq '[.[] | select(.target == "branch" and .enforcement == "active")] | .[0].id')
[ -n "$id" ] || { echo "no active branch ruleset found" >&2; exit 1; }
current=$(gh api "repos/$REPO/rulesets/$id")

next=$(jq --argjson checks "$CHECKS" --argjson app "$ACTIONS_APP_ID" '
  {name, target, enforcement, conditions, bypass_actors,
   rules: ([.rules[] | select(.type != "required_status_checks")] + [{
     type: "required_status_checks",
     parameters: {
       strict_required_status_checks_policy: false,
       do_not_enforce_on_create: false,
       required_status_checks: [$checks[] | {context: ., integration_id: $app}]
     }}])}' <<<"$current")

echo "Ruleset $id ($(jq -r .name <<<"$current")): rules after the change:"
jq -c '.rules[] | {type, checks: (.parameters.required_status_checks // [] | map(.context))}' <<<"$next"

if [ "${1:-}" = "--apply" ]; then
  gh api -X PUT "repos/$REPO/rulesets/$id" --input - <<<"$next" --jq '"applied: " + ([.rules[].type] | join(", "))'
else
  echo "(dry run; pass --apply to change the ruleset)"
fi
