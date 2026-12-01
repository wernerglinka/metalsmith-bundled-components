# Theory of Operations

How `metalsmith-bundled-components` works and why. The README covers usage;
this document covers the design, the invariants the plugin relies on, and the
reasoning behind choices that are not obvious from the code.

## The problem

A component-based site keeps each component's template, styles and script
together in one directory. That is good for authoring and bad for delivery:
the browser wants one stylesheet and one script, containing only what the
site uses. This plugin closes that gap inside a normal Metalsmith build. It
finds the components, works out which ones the site actually uses, and emits
one CSS file and one JS file.

It also does two jobs that fall out of reading every component manifest
anyway: it validates section data in page frontmatter against the rules a
component declares, and it can emit a composed field schema that an external
editor uses to render forms.

## Architecture

```
src/
├── index.js                       # Plugin entry; orchestrates the phases below
├── processors/
│   └── esbuild-processor.js       # CSS and JS bundling, PostCSS, cascade layers
└── utils/
    ├── options.js                 # Defaults and option normalization
    ├── component-discovery.js     # Scan directories, load or infer manifests
    ├── template-parser.js         # Detect which components are used
    ├── dependency-resolver.js     # Transitive requires; dependency ordering
    ├── requirement-validator.js   # Every required component must exist
    ├── validation.js              # Section data validation (also a subpath export)
    ├── schema-emitter.js          # Composed editor schema (also a subpath export)
    ├── css-layers.js              # @layer wrapping and site override lookup
    └── component-helpers.js       # Manifest lookup for validation
```

The plugin is a factory. Options are normalized once when the factory is
called; the returned function runs once per build and may run many times in
watch mode. Nothing is cached between runs and the normalized options object
is never mutated, so repeated runs are independent.

## The build, phase by phase

### 1. Discovery

`collectComponents()` reads `basePath` and `sectionsPath`. Each subdirectory
is one component. If it has a `manifest.json`, that is the component's
definition. If not, a manifest is inferred: `<name>.css` and `<name>.js` are
used when present, and the component has no requirements.

Components come back in `readdirSync` order, which is not sorted and is
platform-dependent. Nothing in the plugin depends on that order for
correctness (see "Why order mostly does not matter").

A manifest that is not valid JSON, or has no `name`, is reported with
`console.error` and the component is dropped; the build continues. A missing
directory is treated as empty, so a site may have only partials or only
sections. Finding no components at all in either directory fails the build,
because that is almost always a wrong path.

Component names must be unique across both directories. A duplicate fails the
build.

### 2. Detecting what is used

`detectUsedComponents()` collects component names from three places:

- **Frontmatter.** Every `sectionType` value at any depth in a file's
  metadata, not only in a top-level `sections` array. This is what lets a tab
  pane or carousel slide embed another component.
- **Template source.** Nunjucks `{% from "..." import ... %}` and
  `{% include "..." %}` statements in a file's contents. The component name is
  the path segment after `_partials` or `sections` (more precisely, after the
  last segment of `basePath` or `sectionsPath`).
- **Layout files.** The same two statements in every `.njk` file under
  `layoutsPath`, read from disk, so components hardcoded in a base layout are
  found.

Only files whose names end in `.html` or `.njk` are inspected in the first two
cases. **This is why the plugin must run after Markdown conversion.** Run
earlier, the pages are still `.md`, none of their sections are detected, and
the bundle contains only what the layouts reference.

### 3. Resolving requirements

`resolveAllDependencies()` walks `requires` (or the legacy `dependencies`)
breadth-first from the used set and returns everything reachable. A name that
is used but not defined is skipped here; it is not an error to mention a
`sectionType` that has no component.

`validateRequirements()` then checks the whole component map, not just the
used set: every name in every `requires` must exist. A missing requirement
fails the build even if the component declaring it is unused, because a
broken manifest is a problem regardless of which pages happen to exist today.

### 4. Section validation

When `validation.enabled` is set (the default), each `.html`, `.htm`, `.md`
or `.markdown` file with a top-level `sections` array has each section checked
against the `validation` block of its component's manifest: required
properties, then `type`, `const`, `enum`, `pattern` and array `items` rules
per declared property, addressed with dot paths.

Errors are printed with `console.error`. With `strict: false` (the default)
the build continues; with `strict: true` it fails. `reportAllErrors` decides
whether a section contributes every failure or only its first.

Validation looks only at top-level `sections`. Nested components are bundled
(phase 2 finds them) but their data is not validated.

### 5. Schema emit

When `schema.enabled` is set, `buildComponentsSchema()` writes
`schema.dest` (default `assets/components-schema.json`): an object keyed by
section name, each value `{ name, fields }`, where `fields` is the section's
`fields` block with every `$use` and `$extends` reference expanded against
the component it names.

Two rules matter here:

- **It is built from every section component, not the used set.** An editor
  needs the full authoring palette, including sections no page uses yet.
- **An unmigrated reference is not an error.** A section that composes a
  component with no `fields` block is left out and reported with
  `console.warn`. A site partway through adopting the format gets a partial
  schema, not a failed build. Unknown references, cycles, and a `$extends`
  that resolves to a single field are authoring mistakes and do fail the
  build. A component marked `"abstract": true` is a composition source only
  and is never emitted.

This file is the contract between a site and its editor. Its shape is public
API: change it only with a version bump that says so.

### 6. Bundling

`bundleWithESBuild()` receives the used base components and the used section
components.

**CSS.** The main entry, then each base component's stylesheets, then each
section's, are read and concatenated into one temporary `main.css`. A `Set`
of absolute paths deduplicates a file that two components list. Sibling
`.css` files of the main entry and the contents of its `styles/` directory
are copied next to the temporary file so the main entry's relative `@import`
statements still resolve. esbuild then bundles that one file, which resolves
the imports and, with `minifyOutput`, minifies everything together.

**PostCSS.** When `postcss.enabled` is set and `plugins` is not empty, a
small esbuild plugin hooks `onLoad` for `.css` and runs each file esbuild
loads through `postcss(plugins)`. That covers the concatenated bundle and
every file reached through `@import`, before imports are resolved and before
minification. PostCSS warnings become esbuild warnings; a PostCSS error fails
the build.

**JavaScript.** A temporary entry file imports the main entry and then each
component script as an ES module. esbuild bundles it into a single IIFE with
tree shaking, targeting `target` (default `es2020`). Components are isolated
from each other by module scope; the single IIFE keeps the whole bundle out
of the global scope.

Both outputs are added to the Metalsmith `files` object at `cssDest` and
`jsDest`; the plugin never writes to the destination itself. Temporary files
live in an `os.tmpdir()` directory that is removed on success and on failure.

A missing main entry, or a stylesheet or script named in a manifest that does
not exist on disk, is skipped silently. That is deliberate for the main
entries, which are optional, and a known soft spot for manifest files, where
a typo produces a quietly smaller bundle.

## Why order mostly does not matter

Concatenation order is fixed and simple: main entry, base components,
sections, each group in discovery order. There is no topological sort of the
concatenated CSS, because the component library's conventions make it
unnecessary: component CSS is namespaced by component class, and component
scripts are modules that do not share globals.

Cascade layers are the exception, and the reason `sortByDependencyOrder()`
exists.

## Cascade layers and site overrides

With `layers.enabled`, each component's CSS is wrapped in
`@layer components.<name> { ... }` and each site override in
`@layer site.<name> { ... }`. Three statements are emitted first:

```css
@layer tokens, base, components, site; /* layers.order */
@layer components.button, components.hero; /* dependency order */
@layer site.hero; /* overrides that exist */
```

The reasoning:

- **Precedence comes from layer order, not specificity.** Anything in `site`
  beats anything in `components`. A site can override a component with a
  one-class rule and never has to edit the component's own files, which keeps
  component directories re-installable from the library.
- **Sublayers are declared in dependency order.** Within a parent layer the
  later-declared sublayer wins. Declaring a component after everything it
  requires means a component can always override the shared base it builds
  on, whatever the names sort to. Without the up-front statement, sublayers
  would rank by first appearance, which is discovery order.
- **Overrides follow the used set.** `<overridesPath>/<name>/<name>.css` is
  picked up for every component in this build, including one that ships no
  stylesheet of its own. An override for an unused component is ignored.
- **The main entry is never wrapped.** It is hand-authored and is where a
  site declares its own layers.
- **A stylesheet containing an `@import` or `@charset` line is not wrapped**,
  because neither is valid inside a layer block. It still ships; it just sits
  outside layer precedence.

Requirement cycles are tolerated in the sort: a component already on the
active path stays where the traversal first reached it.

Layers are off by default because turning them on changes which rules win.

## Error handling

The plugin body is an async function whose rejection is passed to `done`, so
every throw fails the build. esbuild and PostCSS failures are rethrown with a
`CSS bundling failed:` or `JS bundling failed:` prefix and the original error
as `cause`.

What fails the build: no components found, a duplicate component name, a
missing requirement, a schema authoring error, any bundling error, and
section validation errors when `strict` is on.

What only warns: an unreadable manifest (component dropped), a section left
out of the schema, section validation errors when `strict` is off, and a
`sectionType` with no matching component.

## Subpath exports

`metalsmith-bundled-components/schema` and
`metalsmith-bundled-components/validation` expose the schema emitter and the
validator to other tools. `metalsmith-section-pages` uses both so that pages
generated from data are composed and validated by exactly the rules the
bundler applies. They are part of the package's public surface.

## Testing

Integration tests in `test/index.test.js` run a real Metalsmith instance
against the directories in `test/fixtures/`. Unit tests in `test/unit/` cover
the utility modules directly. The PostCSS tests use real PostCSS plugins and
assert on the transformed output, because a test that only checks that a
build succeeds cannot tell whether PostCSS ran.
