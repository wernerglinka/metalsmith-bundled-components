# metalsmith-bundled-components

A Metalsmith plugin that automatically discovers and bundles CSS and JavaScript files from component-based architectures using esbuild

[![metalsmith:plugin][metalsmith-badge]][metalsmith-url]
[![npm: version][npm-badge]][npm-url]
[![license: MIT][license-badge]][license-url]
[![coverage][coverage-badge]][coverage-url]
[![ESM][modules-badge]][npm-url]
[![AI-assisted development](https://img.shields.io/badge/AI-assisted-blue)](https://github.com/wernerglinka/metalsmith-bundled-components/blob/main/CLAUDE.md)

## Features

- **Automatic component discovery** - Scans directories for components and their assets
- **Requirement validation** - Validates that component requirements exist (no complex dependency ordering)
- **esbuild-powered bundling** - Modern, fast bundling with tree shaking and minification
- **CSS @import resolution** - Automatically resolves @import statements in main CSS files
- **Complete minification** - All CSS and JS (main + components) properly minified in production
- **Main entry points** - Bundle your main CSS/JS files alongside components
- **PostCSS integration** - Runs your PostCSS plugins over the bundle and every imported stylesheet
- **Simple, predictable ordering** - Main entries → base components → sections (filesystem order)
- **Component validation** - Validates component properties to prevent silent failures
- **Editor schema emit** - Optionally emits a composed field schema per section for external editors/form generators
- **Tree shaking** - Removes unused code for smaller bundles
- **Convention over configuration** - Sensible defaults with minimal required setup

## Installation

```bash
npm install metalsmith-bundled-components
```

This plugin is published as ESM only and requires Node.js 22 or newer. CommonJS
projects on Node.js 22.12 or newer can still load it, because Node can load ES
modules from CommonJS there; the plugin is the `default` property of the
loaded module. CommonJS projects on anything older should pin to the 0.10.x line.

**Where it goes in the pipeline.** Component detection reads `sectionType`
values and Nunjucks `from`/`include` statements from `.html` and `.njk`
files only, so run the plugin after Markdown has been converted to HTML. Placed
earlier, it sees `.md` files, detects no sections in them, and bundles only
what the layouts reference.

## Usage

Pass `metalsmith-bundled-components` to `metalsmith.use`:

### Basic Usage

```js
import Metalsmith from 'metalsmith';
import bundledComponents from 'metalsmith-bundled-components';

Metalsmith(import.meta.dirname)
  .use(bundledComponents()) // default options
  .build((err) => {
    if (err) throw err;
  });
```

### With Custom Component Paths

```js
import Metalsmith from 'metalsmith';
import bundledComponents from 'metalsmith-bundled-components';

Metalsmith(import.meta.dirname)
  .use(
    bundledComponents({
      basePath: 'components/base',
      sectionsPath: 'components/sections',
      cssDest: 'assets/bundle.css',
      jsDest: 'assets/bundle.js'
    })
  )
  .build((err) => {
    if (err) throw err;
  });
```

### With Main Entry Points

```js
import Metalsmith from 'metalsmith';
import bundledComponents from 'metalsmith-bundled-components';

Metalsmith(import.meta.dirname)
  .use(
    bundledComponents({
      // Bundle main app files along with components
      mainCSSEntry: 'src/styles/main.css',
      mainJSEntry: 'src/scripts/main.js',
      // Component paths
      basePath: 'components/base',
      sectionsPath: 'components/sections'
    })
  )
  .build((err) => {
    if (err) throw err;
  });
```

### Real-World Example with PostCSS Processing

```js
import Metalsmith from 'metalsmith';
import bundledComponents from 'metalsmith-bundled-components';
import autoprefixer from 'autoprefixer';
import cssnano from 'cssnano';

Metalsmith(import.meta.dirname)
  .use(
    bundledComponents({
      basePath: 'lib/layouts/components/_partials',
      sectionsPath: 'lib/layouts/components/sections',
      postcss: {
        enabled: true,
        plugins: [autoprefixer(), cssnano({ preset: 'default' })],
        options: {
          // Additional PostCSS options if needed
        }
      }
    })
  )
  .build((err) => {
    if (err) throw err;
  });
```

This configuration:

1. Uses the default component paths in the `lib/layouts` directory structure
2. Enables PostCSS processing
3. Applies autoprefixer to add vendor prefixes for better browser compatibility
4. Minifies the CSS output using cssnano with default settings

The resulting bundled CSS is concatenated in the fixed order described under Features (main entry, then base components, then sections), prefixed for browser compatibility, and minified for production use.

PostCSS runs on the concatenated bundle and on each file it pulls in through `@import`, before esbuild resolves the imports and minifies. A plugin that throws fails the build. Pass plugin functions or instances, exactly as you would to `postcss()`; with `enabled: true` and an empty `plugins` array nothing is run.

> **Fixed after 1.5.0.** In 1.5.0 and earlier the `postcss` option was accepted but the plugins were never applied to the CSS bundle. If you configured autoprefixer or cssnano there, the output was not prefixed or processed. Upgrading turns them on, so expect the CSS output to change.

### Options

| Option         | Description                                              | Type                   | Default                                                                                                                                                 |
| -------------- | -------------------------------------------------------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `basePath`     | Path to base/atomic components directory                 | `String`               | `'lib/layouts/components/_partials'`                                                                                                                    |
| `sectionsPath` | Path to section/composite components directory           | `String`               | `'lib/layouts/components/sections'`                                                                                                                     |
| `layoutsPath`  | Path to layouts directory for scanning template includes | `String`               | `'lib/layouts'`                                                                                                                                         |
| `cssDest`      | Destination path for bundled CSS                         | `String`               | `'assets/main.css'`                                                                                                                                     |
| `jsDest`       | Destination path for bundled JavaScript                  | `String`               | `'assets/main.js'`                                                                                                                                      |
| `mainCSSEntry` | Main CSS entry point (design tokens, base styles)        | `String`               | `'lib/assets/main.css'`                                                                                                                                 |
| `mainJSEntry`  | Main JS entry point (app initialization code)            | `String`               | `'lib/assets/main.js'`                                                                                                                                  |
| `minifyOutput` | Enable esbuild minification for production builds        | `Boolean`              | `false`                                                                                                                                                 |
| `target`       | esbuild `target` for the JavaScript bundle               | `String` or `String[]` | `'es2020'`                                                                                                                                              |
| `postcss`      | PostCSS configuration (enabled, plugins, options)        | `Object`               | `{ enabled: false, plugins: [], options: {} }`                                                                                                          |
| `validation`   | Section validation configuration                         | `Object`               | `{ enabled: true, strict: false, reportAllErrors: true }`                                                                                               |
| `schema`       | Editor schema emit configuration                         | `Object`               | `{ enabled: false, dest: 'assets/components-schema.json' }`                                                                                             |
| `layers`       | Cascade layer wrapping and site override pickup          | `Object`               | `{ enabled: false, order: ['tokens', 'base', 'components', 'site'], componentsLayer: 'components', siteLayer: 'site', overridesPath: 'lib/overrides' }` |

## Cascade Layers and Site Overrides

A site that installs a component and then wants it to look different has two bad options: edit the canon file, which makes the next update a merge, or out-specify it from site CSS, which turns styling into a specificity contest. Cascade layers remove the contest.

With `layers.enabled`, each component's CSS is wrapped in its own sublayer at concat time, and the site's overrides are appended in a later layer:

```js
.use(
  bundledComponents({
    layers: { enabled: true }
  })
)
```

The bundle then looks like this:

```css
@layer tokens, base, components, site;
@layer components.button, components.hero;
@layer site.hero;

/* main.css, exactly as authored */

@layer components.hero {
  .hero { ... }        /* canon component CSS, untouched on disk */
}

@layer site.hero {
  .hero { --hero-gap: var(--space-l); }   /* lib/overrides/hero/hero.css */
}
```

Anything in `site` beats anything in `components`, whatever its specificity and wherever it sits in the file. A one-class override wins over a canon rule with three, so overrides stay small and canon component directories stay pristine and re-installable.

**Overrides** live at `<overridesPath>/<name>/<name>.css`, mirroring how components themselves are laid out. They are picked up only for components the build actually uses, so a site that overrides nothing ships nothing extra, and an override for an unused component costs nothing. A used component that ships no stylesheet of its own still gets its override, so a site can style a component the library leaves unstyled.

**Sublayer names** keep devtools attribution readable: you can see that a rule came from `components.hero` rather than from an anonymous blob of concatenated CSS.

**Sublayers are declared in dependency order.** Within a parent layer, later-declared sublayers win, so the bundler declares each component's sublayer after the sublayers of everything it `requires`. A shared base section that every component requires (a `commons` section, say) is therefore declared first and ranks lowest, and any component that builds on it can override its rules — regardless of specificity, of where either component's rules sit in the bundle, or of how the component names happen to sort.

**Only assembled CSS is wrapped.** The main entry is hand-authored and passes through exactly as written, which is where a site declares its own `@layer` blocks if it wants them. A component or override stylesheet that contains an `@import` or `@charset` line anywhere is also left unwrapped, since neither is valid inside a layer block; it keeps working, it just does not participate in layer precedence.

The `order` array is emitted as the bundle's `@layer` statement, so precedence comes from configuration rather than from whichever component happened to be concatenated first.

Off by default in 1.x, because turning it on changes which rules win. Expect to spend a little time on rules that previously won by accident.

## Component Structure

The plugin expects components to be organized in a specific structure:

```
lib/
└─ layouts/
   ├─ components/
   │  ├─ _partials/          # Atomic/base components
   │  │  ├─ button/
   │  │  │  ├─ button.njk
   │  │  │  ├─ button.css
   │  │  │  ├─ button.js
   │  │  │  └─ manifest.json (optional)
   │  │  └─ image/
   │  │     ├─ image.njk
   │  │     └─ image.css
   │  └─ sections/           # Composite components
   │      ├─ banner/
   │      │   ├─ banner.njk
   │      │   ├─ banner.css
   │      │   ├─ banner.js
   │      │   └─ manifest.json
   │      └─ media/
   │          ├─ media.njk
   │          ├─ media.css
   │          └─ manifest.json
   └─ pages/
      ├─ default.njk
      └─ home.njk
```

### Component Manifest

Each component can include an optional `manifest.json` file:

```json
{
  "name": "banner",
  "type": "section",
  "description": "banner section with background image",
  "styles": ["banner.css", "banner-responsive.css"],
  "scripts": ["banner.js"],
  "requires": ["button", "image"]
}
```

If no manifest file is present, the plugin will auto-generate one based on the component name:

- It will look for `<component-name>.css` and `<component-name>.js` files
- Requirements must be explicitly defined in a manifest file if component depends on others

## Section Validation

The plugin includes validation capabilities to catch common configuration errors in your frontmatter/YAML that would otherwise result in "silent failures" - where the site builds successfully but renders incorrectly.

### Common Problems Solved

- **Type coercion issues**: `isAnimated: "false"` (string) always evaluates to `true` in templates
- **Invalid enum values**: `buttonStyle: "blue"` when CSS only supports `primary`, `secondary`, `ghost`
- **Misspelled properties**: `titleTag: "header"` instead of valid HTML heading tags

### Manifest with Validation Rules

Add a `validation` object to your component's `manifest.json`:

```json
{
  "name": "hero",
  "type": "section",
  "styles": ["hero.css"],
  "scripts": [],
  "requires": ["button", "image"],
  "validation": {
    "required": ["sectionType"],
    "properties": {
      "sectionType": {
        "type": "string",
        "const": "hero"
      },
      "isReverse": {
        "type": "boolean"
      },
      "containerFields.isAnimated": {
        "type": "boolean"
      },
      "containerFields.background.imageScreen": {
        "type": "string",
        "enum": ["light", "dark", "none"]
      },
      "text.titleTag": {
        "type": "string",
        "enum": ["h1", "h2", "h3", "h4", "h5", "h6"]
      },
      "ctas": {
        "type": "array",
        "items": {
          "properties": {
            "isButton": {
              "type": "boolean"
            },
            "buttonStyle": {
              "type": "string",
              "pattern": "^(primary|secondary|ghost|none)( small)?$"
            }
          }
        }
      }
    }
  }
}
```

### Validation Features

**Type Validation**: Ensure fields are actual booleans, strings, numbers, or arrays - not string representations.

**Enum Validation**: Restrict values to predefined options (e.g., `titleTag: ["h1", "h2", "h3"]`).

**Pattern Validation**: Match values against a regex pattern. Use this instead of `enum` when values support compound forms, e.g., `buttonStyle` accepts a base style optionally followed by `small`:

```json
"buttonStyle": {
  "type": "string",
  "pattern": "^(primary|secondary|tertiary|inverted)( small)?$"
}
```

This accepts `"primary"`, `"tertiary small"`, `"inverted small"`, etc.

**Nested Properties**: Use dot notation for nested validation (`containerFields.isAnimated`).

**Array Items**: Validate properties within array elements.

**Helpful Error Messages**: Get error messages with file context and helpful tips.

Validation covers `.html`, `.htm`, `.md` and `.markdown` files that carry a top-level `sections` array. Sections nested deeper in the frontmatter are bundled but not validated.

### Error Message Example

Errors are written to stderr, one entry per failure:

```
Section Validation Errors:

  Section 0 (hero) in index.html:
  containerFields.isAnimated: expected boolean, got string "false"
Tip: String "false" evaluates to true in templates. Use boolean false instead.

  Section 0 (hero) in index.html:
  text.titleTag: "header" is invalid. Must be one of: h1, h2, h3, h4, h5, h6
Tip: Use h1, h2, h3, h4, h5, or h6 instead of "header".

  Section 0 (hero) in index.html:
  ctas[0].buttonStyle: "blue" does not match pattern ^(primary|secondary|ghost|none)( small)?$
```

With `reportAllErrors: true` (the default) every missing required property is reported, along with the first failing constraint of each declared property. With `reportAllErrors: false` only the first failure in each section is reported. In 1.5.0 and earlier the option had no effect and only the first failure was ever reported.

### Validation Configuration

Configure validation behavior in plugin options:

```js
Metalsmith(import.meta.dirname)
  .use(
    bundledComponents({
      validation: {
        enabled: true, // Enable/disable validation
        strict: false, // Fail build on errors vs warnings only
        reportAllErrors: true // Report every failure in a section vs only the first
      }
    })
  )
  .build((err) => {
    if (err) throw err;
  });
```

## Editor Schema

For external editors or form generators that author section content, the plugin can emit a single JSON artifact describing every section's fields. The plugin already discovers all components and follows their `requires` graph; with `schema.enabled`, it surfaces the composed result so the editor never has to re-implement component composition.

Enable it in plugin options:

```js
Metalsmith(import.meta.dirname)
  .use(
    bundledComponents({
      schema: {
        enabled: true, // off by default
        dest: 'assets/components-schema.json' // where the artifact is written
      }
    })
  )
  .build((err) => {
    if (err) throw err;
  });
```

The artifact is a JSON object keyed by section name. Each entry has the shape `{ "name": "<section>", "fields": { ... } }`, where `fields` is the fully resolved, nested field tree. It is built from **all** section components, not the tree-shaken set, so an editor always sees the full authoring palette regardless of what a given build uses.

### The `fields` block

Add a `fields` block to a component's `manifest.json` alongside `validation`. It mirrors the data shape your templates render:

- A node with a string `widget` is a **leaf field**. Recognized widgets include `text`, `markdown`, `select`, `checkbox`, and `image` (an editor may define more). A leaf may also carry `label`, `default`, `help`, and the constraint keys `enum`, `required`, and `type`.
- An **array of objects** uses `widget: "array"` with an `items` field tree describing one entry.
- Any other object is a **group**; its nesting becomes the field's path in the frontmatter.

```json
{
  "name": "text",
  "type": "partial",
  "fields": {
    "title": { "widget": "text", "label": "Title", "default": "" },
    "titleTag": { "widget": "select", "label": "Title level", "enum": ["h1", "h2", "h3"], "default": "h2" },
    "prose": { "widget": "markdown", "label": "Body", "default": "" }
  }
}
```

### Composition: `$use` and `$extends`

So that shared field groups are defined once on a partial and reused, composition has two forms:

- **`$use`** inserts a partial's fields **under a named key**. Sibling keys on the same node deep-merge over the inherited fields, letting a section override one inherited field without redefining the group. A partial whose entire `fields` block is a single field (for example a `ctas` partial that is one `widget: "array"` field) also resolves through `$use`.
- **`$extends`** spreads one or more partials' fields **into the current level** instead of nesting them. Use it for fields that live at the section root and are shared by every section.

```json
{
  "name": "banner",
  "type": "section",
  "requires": ["ctas", "text", "image", "commons"],
  "fields": {
    "isReverse": { "widget": "checkbox", "label": "Reverse layout", "default": false },
    "text": { "$use": "text" },
    "image": { "$use": "image" },
    "ctas": { "$use": "ctas" },
    "$extends": ["commons"]
  }
}
```

Here `text`, `image`, and `ctas` are inserted under their keys, while the shared `commons` fields (such as a `containerFields` wrapper) are spread onto the section root. `$use` and `$extends` targets should also appear in `requires`. Unknown references and reference cycles throw a build error; a `$extends` target that resolves to a single leaf field (rather than a group) also throws.

Components without a `fields` block are simply omitted from the schema, so you can migrate components to the format incrementally. That holds for references too: a section whose `$use`/`$extends` target has no `fields` block yet is left out of the schema and reported with a warning on stderr, rather than failing the build. A site partway through migration gets a partial schema that fills in as its components are updated. A component that needs a `fields` block only as a shared composition source (referenced by other components via `$use`/`$extends`) but is not an authorable section itself can set `"abstract": true` to stay out of the emitted schema while remaining available for composition.

## Additional PostCSS Examples

### Adding Custom Media Queries Support

```js
import Metalsmith from 'metalsmith';
import bundledComponents from 'metalsmith-bundled-components';
import autoprefixer from 'autoprefixer';
import cssnano from 'cssnano';
import postcssCustomMedia from 'postcss-custom-media';

Metalsmith(import.meta.dirname)
  .use(
    bundledComponents({
      postcss: {
        enabled: true,
        plugins: [postcssCustomMedia(), autoprefixer(), cssnano({ preset: 'default' })]
      }
    })
  )
  .build((err) => {
    if (err) throw err;
  });
```

### Adding Nested Rules Support

```js
import Metalsmith from 'metalsmith';
import bundledComponents from 'metalsmith-bundled-components';
import postcssNested from 'postcss-nested';
import autoprefixer from 'autoprefixer';

Metalsmith(import.meta.dirname)
  .use(
    bundledComponents({
      postcss: {
        enabled: true,
        plugins: [postcssNested(), autoprefixer()]
      }
    })
  )
  .build((err) => {
    if (err) throw err;
  });
```

## CSS Processing & @import Resolution

The plugin provides CSS processing with automatic @import resolution:

### How CSS Processing Works

1. **Concatenation**: Main CSS entry + all component CSS files are combined
2. **Temp Directory Setup**: Combined CSS and @import dependencies copied to temporary directory
3. **@import Resolution**: esbuild processes the combined CSS to resolve all @import statements
4. **Minification**: When `minifyOutput: true`, all CSS (main + components) is minified together
5. **Output**: Final processed CSS written to build directory
6. **Cleanup**: Temporary files automatically cleaned up

### @import Support

Your main CSS file can use @import statements with the following supported directory structure:

```css
/* main.css */
@import "./styles/_design-tokens.css";
@import "./styles/_base.css";
@import "./_utilities.css"; /* Files in same directory */

/* Your main application styles */
body {
  font-family: var(--font-primary);
  line-height: var(--line-height);
}
```

**Expected Directory Structure:**

```
lib/assets/
├── main.css               /* Main CSS entry point */
├── _utilities.css         /* CSS files in same directory */
└── styles/                /* Subdirectory for @imports */
    ├── _design-tokens.css
    ├── _base.css
    └── _components.css
```

The plugin automatically:

- ✅ **Copies imported files** to temp directory preserving relative paths
- ✅ **Resolves @import statements** using esbuild bundling
- ✅ **Combines with component CSS** for a single output file
- ✅ **Applies minification** to the entire combined CSS when enabled

### Production Minification

When `minifyOutput: true` is set:

```js
Metalsmith(import.meta.dirname).use(
  bundledComponents({
    mainCSSEntry: 'lib/assets/main.css',
    minifyOutput: process.env.NODE_ENV === 'production' // Enable in production
  })
);
```

**Result**: All CSS (main entry + imported files + component styles) is fully minified into a single optimized file.

## Test Coverage

This plugin is tested with Node's native `node:test` runner and `--experimental-test-coverage`.

## Debug

To enable debug logs, set the `DEBUG` environment variable to `metalsmith-bundled-components*`:

```js
metalsmith.env('DEBUG', 'metalsmith-bundled-components*');
```

To see debug output from every plugin whose namespace starts with `metalsmith-`, set `DEBUG` to `metalsmith-*`.

## CLI Usage

To use this plugin with the Metalsmith CLI, add `metalsmith-bundled-components` to the `plugins` key in your `metalsmith.json` file:

```json
{
  "plugins": [
    {
      "metalsmith-bundled-components": {
        "basePath": "lib/layouts/components/_partials",
        "sectionsPath": "lib/layouts/components/sections",
        "minifyOutput": true
      }
    }
  ]
}
```

PostCSS plugins are JavaScript functions and cannot be expressed in `metalsmith.json`. To use PostCSS, configure the plugin through the JavaScript API.

## Subpath Exports

Two internal modules are exported for tools that need the same logic the plugin uses, such as a generator that builds pages from data:

```js
import { buildComponentsSchema, resolveFields } from 'metalsmith-bundled-components/schema';
import { validateSection, validateSections } from 'metalsmith-bundled-components/validation';
```

`validateSection(section, validation, context)` returns `{ valid, error }` for the first failure. `validateSections(sections, getManifest, fileName, { reportAllErrors })` returns an array of error objects. These follow the plugin's version; treat a change to them as you would a change to the plugin's options.

## License

MIT

## Development transparency

Portions of this project were developed with the assistance of AI tools including Claude and Claude Code. These tools were used to:

- Generate or refactor code
- Assist with documentation
- Troubleshoot bugs and explore alternative approaches

All AI-assisted code has been reviewed and tested to ensure it meets project standards. See the included [CLAUDE.md](CLAUDE.md) file for more details.

[npm-badge]: https://img.shields.io/npm/v/metalsmith-bundled-components.svg
[npm-url]: https://www.npmjs.com/package/metalsmith-bundled-components
[metalsmith-badge]: https://img.shields.io/badge/metalsmith-plugin-green.svg?longCache=true
[metalsmith-url]: https://metalsmith.io
[license-badge]: https://img.shields.io/github/license/wernerglinka/metalsmith-bundled-components
[license-url]: LICENSE
[coverage-badge]: https://img.shields.io/badge/test%20coverage-97%25-brightgreen
[coverage-url]: #test-coverage
[modules-badge]: https://img.shields.io/badge/module-ESM-blue
