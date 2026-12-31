# handrails

Guided tours for React apps: a self-playing demo or a hands-on walkthrough of
the real UI, with narration, and a Rails engine that stores tours and marks what
a tour created. **PUBLIC repo** — never put a secret, hostname, IP or
private-project detail in it; `bin/check-public-safe` enforces that in CI.

## Ships

| Package | Path | Registry |
|---------|------|----------|
| `@byscott-io/handrails` (npm) | repo root, `src/` | public npm + GitHub Packages |
| `handrails` (gem, Rails engine) | repo root, `app/`, `lib/` | rubygems.org |

One version for both, in `VERSION`.

## Commands

```bash
yarn test     # vitest (jsdom)
yarn lint
yarn build    # dist/ plus dist/handrails.css
bundle exec rspec    # against spec/dummy, an in-memory SQLite Rails app
bundle exec rubocop
ruby bin/check-public-safe --all
```

Writing tours: `docs/TOURS.md`. Releasing: `docs/RELEASING.md`.

Behaviour rules are in `.claude/rules/`, not restated here.
