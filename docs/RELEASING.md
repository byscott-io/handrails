# Releasing handrails

The gem and the npm package share one `VERSION` file and release together, to
three registries: RubyGems, public npm, and GitHub Packages.

**A published version can never be changed.** npm renders the README from the
published package and only refreshes it with the next version. So every doc is
final and committed before anything is built or published.

## Steps, in order

1. `rake version:bump[X.Y.Z]`, then `bundle install`. Confirm `VERSION`,
   `package.json` and `Gemfile.lock` (`handrails (X.Y.Z)`) agree.
2. `CHANGELOG.md`: a dated `## X.Y.Z` entry.
3. README and `docs/`: final for this version. The CHANGELOG entry says
   what a consuming app must change, if anything.
4. All green, then commit to master:
   `bundle exec rspec`, `bundle exec rubocop`, `yarn lint`, `yarn test`,
   `yarn build`, `ruby bin/check-public-safe --all`.
5. **Read the dry runs as a work list, not a receipt.** `npm pack --dry-run`:
   every file in `files` is present (dist, LICENSE, README, CHANGELOG) and there
   are no warnings. The gem's file list is checked in CI, which reruns the suite
   against the built gem.
6. **Verify the artifacts.** Install the packed tarball into a real app (copy
   it into the app's `node_modules/@byscott-io/handrails`), build the app, and
   play its tours in a browser.
7. `rm -f pkg/*.gem && bundle exec rake build` puts the gem in
   `pkg/handrails-X.Y.Z.gem`. Use `rake build`, not `gem build`, which drops
   the file in the repo root. Clear `pkg/` first: rake leaves every earlier
   version there, and a `gem push pkg/*.gem` then tries the oldest first.
   Build from the release tag, since `dist/` is whatever the last
   `yarn build` left, on whatever branch that was.
8. Publish npm to **public npm**:
   `npm publish --registry https://registry.npmjs.org` (`publishConfig.access`
   is `public`, which a scoped package's first publish needs). Naming the
   registry keeps a user-level `@byscott-io` mapping from sending it to
   GitHub Packages instead.
9. Publish npm to **GitHub Packages** too. Apps that resolve `@byscott-io`
   from GitHub Packages cannot see a release that only reached public npm.
   ```
   printf '@byscott-io:registry=https://npm.pkg.github.com\n//npm.pkg.github.com/:_authToken=${GITHUB_TOKEN}\n' > .npmrc.ghpkg
   npm publish --userconfig .npmrc.ghpkg --registry https://npm.pkg.github.com
   rm .npmrc.ghpkg   # never commit it
   ```
10. Push the gem: `GEM_HOST_API_KEY="$RUBYGEMS_TOKEN" gem push pkg/handrails-X.Y.Z.gem`.
11. Tag: `git tag -a vX.Y.Z -m "handrails X.Y.Z" && git push origin vX.Y.Z`.
12. Confirm all three registries show X.Y.Z:
    ```
    curl -s https://rubygems.org/api/v1/versions/handrails/latest.json
    npm view @byscott-io/handrails version --registry https://registry.npmjs.org
    npm view @byscott-io/handrails version --registry https://npm.pkg.github.com
    ```
    Public npm can take a few minutes to show a new version.
