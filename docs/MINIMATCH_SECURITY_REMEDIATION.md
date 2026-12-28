# NestJS CLI minimatch security override

## Finding

The backend lockfile previously resolved `minimatch@11.0.9` through the development-only dependency `@nestjs/cli@12.0.15`. Upstream advisories identified affected version ranges, including moderate-severity denial-of-service/cache issues and a low-severity matcher-cache integrity issue.

## Change in this branch

- Keep `@nestjs/cli@12.0.15` unchanged.
- Add a narrowly scoped npm override: `@nestjs/cli > minimatch = 11.0.27`.
- Update the lockfile entries for `minimatch@11.0.27`, `@isaacs/nonrecursive-glob-match@1.1.13`, and `brace-expansion@5.1.6`. The existing `balanced-match@4.0.4` satisfies the updated brace-expansion range.
- Add CI checks for `npm ls minimatch` and `npm audit --audit-level=moderate` before the backend migration/tests/build steps.
- Add a targeted OSV-Scanner reusable-workflow job for `backend/package-lock.json`, with SARIF upload and fail-on-vulnerability behavior.

## Validation required

The backend CI must prove that `npm ci` accepts the manifest and lockfile, the resolved tree contains the override, the npm audit passes, and all existing migrations, typechecks, tests, and build pass. The targeted OSV scan and upstream GitHub Advisory Database should also be rechecked after the new lockfile is scanned.

## Safety and maintenance

- This override applies only to the NestJS CLI development dependency; it does not change the NestJS CLI version or application runtime dependencies.
- No `npm audit fix --force` was used.
- Keep this override until a reviewed upstream NestJS CLI release resolves to a non-affected minimatch version; then remove the override and regenerate the lockfile through npm.
- This is a draft PR only. Do not merge until all checks pass and the resolved dependency tree has been verified.
