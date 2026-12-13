# CLAUDE.md

Use [README.md](README.md) for setup and [AGENTS.md](AGENTS.md) for working conventions.

## Architecture

- `web/` is the production React app. Its routes live in `web/src/app/`, and its browser-independent code and typed API contract live in `web/core/`.
- `server/index.js` starts Express. `server/redesign2.js` serves `/api/v2`; the lab HTML is in `server/labs/`. `api/og/` handles Vercel preview images.
- `web/design/` is the current design canvas. Its build spec and release worklog are in `docs/redesign2/`. The previous app and its design-review tool live in `legacy/`.
- `supabase/` owns schema migrations and fixtures. Bulk content jobs are in `poetry_quality_and_curation/` and `scripts/` until the pipeline move. Read the relevant job's write targets before running it.

## Testing

Use the journeys for reader behavior and the server suite for the API contract. Use pure-logic unit tests for precise cases the journeys cannot express. Run `npm --prefix web run check:features` when changing feature coverage.

- Mock reader journeys: `npm --prefix web run test:journeys`.
- Server contract: `npm run test:run` and `npm run test:db` on a seeded local Postgres.
- Legacy smoke: `npm run build`, then `npm --prefix legacy run test:e2e`.
- Record independent verification, preview and release checks in `docs/redesign2/WORKLOG.md`.

## Agent System

15 specialized agents live in `.claude/agents/`. Cursor discovers them via `.cursor/rules/agents.mdc`.

**Agents:** `test-orchestrator`, `test-suite-maintainer`, `test-coverage-reviewer`, `ci-test-guardian`, `git-workflow-manager`, `worktree-manager`, `github-issue-manager`, `docs-sync-reviewer`, `ui-ux-reviewer`, `design-review-agent`, `design-sprint-lead`, `design-generator`, `design-reviewer`, `design-review-setup`, `scroll-animation-designer`

The design-review-agent and design-review-setup agents cover the legacy design-review tool. The four test agents focus on reader journeys and the server contract.

**Skills (`.claude/skills/`):** `/design-sprint`, `/screenshot-audit`, `/commit-push`, `/professional-readme`

**Maintenance Rule -- MANDATORY when creating or modifying agents:**

1. Update `.cursor/rules/agents.mdc` -- keep the Agent Registry table, coordination flow, and file list in sync
2. Update this section of `CLAUDE.md` -- keep the agent list above current
3. If the new/changed agent alters coordination patterns, update the flow diagram and Key Coordination Patterns in `.cursor/rules/agents.mdc`

## Git Workflow

**Branch Protection:** Never commit to main. Use feature branches (`feature/`, `bugfix/`, `docs/`, `chore/`).

**Conventional Commits Required:**

```
<type>(<scope>): <description>

[optional body]
[Fixes #123]  # REQUIRED for bug fixes
```

**Types:** `feat`, `fix`, `docs`, `test`, `refactor`, `perf`, `chore`, `ci`

**GitHub Issue Tracking:**

- Always create issues for bugs/failures
- Check existing: `gh issue list`
- Link in commits: `Fixes #123`
- Use `github-issue-manager` agent for complex issues

**Git Worktrees:**
Use `worktree-manager` agent (`.claude/agents/worktree-manager.md`) for parallel development:

```bash
git worktree add ../poetry-feature-a feature/feature-a
cd ../poetry-feature-a && claude
```

## Security: API Keys & Sensitive Tokens

**CRITICAL: Never expose API keys, tokens, or credentials in chat or terminal output.**

### The Golden Rule

> **Claude MUST NEVER display, echo, or log the actual values of API keys, tokens, passwords, or any sensitive credentials.**

### Required Pattern for All Sensitive Data

#### 1. Always Ask for the Environment Variable Name

- BAD: "What's your Supabase API key?"
- GOOD: "What's the name of your environment variable? (e.g., SUPABASE_SERVICE_ROLE_KEY)"

#### 2. Verify Existence Without Exposing Value

```bash
# Check if key exists in .env file
grep -q "^SUPABASE_SERVICE_ROLE_KEY=" .env && echo "Found" || echo "Not found"

# Verify it's not empty (without showing value)
[ -n "$(grep "^SUPABASE_SERVICE_ROLE_KEY=" .env | cut -d'=' -f2-)" ] && echo "Has value" || echo "Empty"
```

#### 3. Use Variables in Commands (Never Inline Values)

```bash
# CORRECT: Use environment variable
source .env && supabase link --project-ref $PROJECT_REF

# WRONG: Never do this
supabase link --project-ref abcd1234xyz  # Exposes the ref!

# CORRECT: For API requests
curl -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" https://api.example.com

# WRONG: Never inline the token
curl -H "Authorization: Bearer eyJhbGc..." https://api.example.com
```

### User Setup Instructions

When a user needs to set up API keys, guide them through this process:

```bash
# 1. Create .env file if it doesn't exist
cat > .env << 'EOF'
# Supabase Configuration
SUPABASE_PROJECT_REF=your-project-ref-here
SUPABASE_SERVICE_ROLE_KEY=your-service-role-key-here
SUPABASE_ANON_KEY=your-anon-key-here
SUPABASE_PERSONAL_ACCESS_TOKEN=your-personal-access-token-here

# Gemini API
VITE_GEMINI_API_KEY=your-gemini-api-key-here

# Add other keys as needed
EOF

# 2. Ensure .env is gitignored (verify)
grep -q "^\.env$" .gitignore && echo ".env is gitignored" || echo ".env" >> .gitignore

# 3. Set proper permissions
chmod 600 .env
```

### Validating Setup (Without Exposure)

```bash
# Check all required keys are present
required_keys=("SUPABASE_PROJECT_REF" "SUPABASE_SERVICE_ROLE_KEY" "VITE_GEMINI_API_KEY")
for key in "${required_keys[@]}"; do
    if grep -q "^${key}=" .env && [ -n "$(grep "^${key}=" .env | cut -d'=' -f2-)" ]; then
        echo "$key is configured"
    else
        echo "$key is missing or empty"
    fi
done
```

### If a Token Gets Exposed

If you or Claude accidentally exposes a token in chat or terminal:

1. **Immediately rotate/regenerate** the token in the service's dashboard:
   - Supabase: Project Settings > API > Generate new key
   - Gemini: Google AI Studio > Get API Key > Regenerate
   - GitHub: Settings > Developer settings > Personal access tokens > Regenerate
2. **Update .env** with the new token:
   ```bash
   # Edit .env securely (opens in default editor)
   nano .env  # or vim, code, etc.
   ```
3. **Verify the old token is revoked:**
   ```bash
   # Test that old token no longer works (use new one)
   source .env && curl -H "Authorization: Bearer $YOUR_TOKEN_NAME" <endpoint>
   ```
4. **For Git history exposure:**
   - If committed: Rotate immediately, rewrite history with `git filter-branch` or BFG Repo Cleaner
   - If pushed to remote: Treat as compromised permanently, rotate ALL tokens

### Common Scenarios

**Scenario 1: Supabase CLI Authentication**

```bash
# CORRECT
source .env && echo $SUPABASE_PERSONAL_ACCESS_TOKEN | supabase login

# WRONG - exposes token in terminal history
supabase login --token sbp_abc123xyz...
```

**Scenario 2: Testing API Endpoints**

```bash
# CORRECT - token stays hidden
source .env && curl -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" \
  "https://your-project.supabase.co/rest/v1/poems" | jq '.[] | .title'

# WRONG - token visible in output and history
curl -H "Authorization: Bearer eyJhbGciOiJIUzI1..." https://...
```

**Scenario 3: Debugging Environment Variables**

```bash
# CORRECT - confirm variables are loaded without showing values
source .env && env | grep -E "SUPABASE|GEMINI" | cut -d'=' -f1

# WRONG - prints all values
env | grep SUPABASE
```

### Claude's Responsibilities

As Claude, when working with sensitive data:

1. Always ask for variable names, never ask for actual values
2. Use bash commands that reference variables, never echo/print their values
3. Verify setup using existence checks, not value checks
4. If you need to use a token in a command, use `$VARIABLE_NAME` pattern
5. Educate the user if they try to paste a token directly in chat
6. Never read `.env` file contents directly -- only use bash to check existence and retrieve values without displaying them

### Example Claude Behavior

**User:** "I need to set up Supabase CLI"

**Claude:** "I'll help you set up Supabase CLI authentication. First, what's the name of your environment variable for the Supabase personal access token?

It's typically called `SUPABASE_PERSONAL_ACCESS_TOKEN` and should be in your `.env` file.

If you don't have it yet:

1. Go to https://supabase.com/dashboard/account/tokens
2. Generate a new personal access token
3. Add it to your `.env` file as `SUPABASE_PERSONAL_ACCESS_TOKEN=<token>`

Once it's in `.env`, I can help you authenticate without exposing the token."

### Testing in CI/CD

In GitHub Actions, use repository secrets (never commit tokens):

```yaml
env:
  VITE_GEMINI_API_KEY: ${{ secrets.GEMINI_API_KEY }}
  SUPABASE_ACCESS_TOKEN: ${{ secrets.SUPABASE_ACCESS_TOKEN }}
```

Secrets are automatically masked in logs, but still follow the principle of minimal exposure.
