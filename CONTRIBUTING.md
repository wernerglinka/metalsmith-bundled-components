# Contributing to metalsmith-bundled-components

Bug reports and pull requests are welcome.

## Setup

The plugin is ESM-only, requires Node.js 22 or newer, and has no build step:
`src/` is what ships.

```bash
git clone https://github.com/wernerglinka/metalsmith-bundled-components.git
cd metalsmith-bundled-components
npm install
```

## Before opening a pull request

```bash
npm run lint    # Biome: lint and format, applying fixes
npm test        # node:test, integration and unit suites
npm run coverage
```

- Add or update tests for every behavior change. Integration tests live in
  `test/index.test.js` and use a real Metalsmith instance against the
  fixtures in `test/fixtures/`; unit tests live in `test/unit/`. Do not mock
  Metalsmith.
- Update `README.md` when an option, default, or output shape changes, and
  `docs/THEORY.md` when the design changes.
- Do not edit `CHANGELOG.md`. It is generated from commit messages at
  release time.

## Commit messages

Use a semantic prefix: `feat:`, `fix:`, `docs:`, `test:`, `refactor:`,
`perf:`, `chore:`. Commits prefixed `chore:`, `ci:` or `dev:` are left out of
the changelog.

## Reporting a bug

Include the plugin version, your Node.js version, the options you pass, and
the smallest component layout that reproduces the problem. Output from
`DEBUG=metalsmith-bundled-components*` helps.

## License

By contributing you agree that your contributions are licensed under the
project's MIT license.
