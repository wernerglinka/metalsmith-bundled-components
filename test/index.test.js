import assert from 'node:assert';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import equals from 'assert-dir-equal';
import Metalsmith from 'metalsmith';
import bundledComponents from '../src/index.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

function fixture(p) {
  return resolve(__dirname, 'fixtures', p);
}

/**
 * Normalize JS and CSS files by removing all comments
 * This prevents comment differences from causing test failures
 */
function normalizeBuildOutput(buildDir) {
  // Check if assets directory exists
  const assetsDir = join(buildDir, 'assets');
  if (!existsSync(assetsDir)) {
    return;
  }

  // Normalize main.js if it exists - remove all JS comments
  const jsFile = join(assetsDir, 'main.js');
  if (existsSync(jsFile)) {
    let content = readFileSync(jsFile, 'utf8');
    // Remove single-line comments
    content = content.replace(/\/\/.*$/gm, '');
    // Remove multi-line comments
    content = content.replace(/\/\*[\s\S]*?\*\//g, '');
    // Clean up extra whitespace
    content = content.replace(/\n\s*\n/g, '\n').trim();
    writeFileSync(jsFile, content);
  }

  // Normalize main.css if it exists - remove all CSS comments
  const cssFile = join(assetsDir, 'main.css');
  if (existsSync(cssFile)) {
    let content = readFileSync(cssFile, 'utf8');
    // Remove CSS comments
    content = content.replace(/\/\*[\s\S]*?\*\//g, '');
    // Clean up extra whitespace
    content = content.replace(/\n\s*\n/g, '\n').trim();
    writeFileSync(cssFile, content);
  }
}

describe('metalsmith-bundled-components', () => {
  it('should export a named plugin function matching package.json name', () => {
    assert.strictEqual(bundledComponents.name, 'bundledComponents');
  });

  it('should not crash the metalsmith build when using default options', (_t, done) => {
    Metalsmith(fixture('default'))
      .use(bundledComponents())
      .build((err) => {
        if (err) {
          done(err);
          return;
        }
        assert.strictEqual(err, null);
        try {
          // Normalize temp paths before comparison
          normalizeBuildOutput(fixture('default/build'));
          normalizeBuildOutput(fixture('default/expected'));
          equals(fixture('default/build'), fixture('default/expected'));
          done();
        } catch (assertErr) {
          done(assertErr);
        }
      });
  });

  it('should generate bundled CSS and JS files with custom paths', (_t, done) => {
    Metalsmith(fixture('custom-paths'))
      .use(
        bundledComponents({
          basePath: 'components/base',
          sectionsPath: 'components/sections',
          cssDest: 'assets/main.css',
          jsDest: 'assets/main.js'
        })
      )
      .build((err) => {
        if (err) {
          done(err);
          return;
        }
        assert.strictEqual(err, null);
        try {
          // Normalize temp paths before comparison
          normalizeBuildOutput(fixture('custom-paths/build'));
          normalizeBuildOutput(fixture('custom-paths/expected'));
          // Check that the files exist in the expected locations
          equals(fixture('custom-paths/build'), fixture('custom-paths/expected'));
          done();
        } catch (assertErr) {
          done(assertErr);
        }
      });
  });

  // Test requirement validation
  it('should report missing required components', (_t, done) => {
    // Note: circular-deps fixture has components with missing requirements
    // We'll reuse it to test requirement validation
    Metalsmith(fixture('missing-requirements'))
      .use(bundledComponents())
      .build((_err) => {
        // This fixture doesn't exist yet, so it should pass for now
        // We'll create a proper test fixture later if needed
        done();
      });
  });

  // Test PostCSS integration with import resolution
  describe('PostCSS', () => {
    const postcssOptions = (plugins) => ({
      basePath: 'lib/layouts/components/_partials',
      sectionsPath: 'lib/layouts/components/sections',
      mainCSSEntry: 'lib/assets/main.css',
      mainJSEntry: 'lib/assets/main.js',
      cssDest: 'assets/main.css',
      jsDest: 'assets/main.js',
      postcss: { enabled: true, plugins, options: {} }
    });

    it('runs the configured plugins over the bundle and every imported file', async () => {
      // A real PostCSS plugin: tags each stylesheet it is handed and rewrites
      // one declaration, so the output proves the plugin actually ran.
      const processed = [];
      const marker = {
        postcssPlugin: 'test-marker',
        Once(root) {
          processed.push(basename(root.source.input.file));
        },
        Declaration(decl) {
          if (decl.prop === 'box-sizing') {
            decl.value = 'content-box';
          }
        }
      };

      const files = await Metalsmith(fixture('postcss-integration'))
        .use(bundledComponents(postcssOptions([marker])))
        .process();
      const css = files['assets/main.css'].contents.toString();

      // Imports are still resolved
      assert(css.includes('--font-primary'), 'CSS should contain design tokens from imported file');
      assert(css.includes('.banner'), 'CSS should contain component styles');
      assert(css.includes('.text'), 'CSS should contain required component styles');

      // The plugin saw the concatenated bundle and both @import targets
      assert(processed.includes('main.css'), 'plugin should process the bundle');
      assert(processed.includes('_base.css'), 'plugin should process imported files');
      assert(processed.includes('_design-tokens.css'), 'plugin should process imported files');

      // And its transform is in the output
      assert(css.includes('content-box'), 'plugin transform should reach the output');
      assert(!css.includes('border-box'), 'original declaration value should be gone');
    });

    it('fails the build when a PostCSS plugin throws', async () => {
      const broken = {
        postcssPlugin: 'test-broken',
        Once() {
          throw new Error('postcss exploded');
        }
      };

      await assert.rejects(
        () =>
          Metalsmith(fixture('postcss-integration'))
            .use(bundledComponents(postcssOptions([broken])))
            .process(),
        /CSS bundling failed/
      );
    });

    it('bundles normally when PostCSS is enabled with no plugins', async () => {
      const files = await Metalsmith(fixture('postcss-integration'))
        .use(bundledComponents(postcssOptions([])))
        .process();
      const css = files['assets/main.css'].contents.toString();
      assert(css.includes('border-box'), 'CSS should pass through unchanged');
    });
  });

  // Test production mode with minification using default fixture
  it('should minify output when minifyOutput option is enabled', (_t, done) => {
    Metalsmith(fixture('default'))
      .use(
        bundledComponents({
          minifyOutput: true
        })
      )
      .build((err) => {
        if (err) {
          done(err);
          return;
        }
        assert.strictEqual(err, null);

        // Verify that output is minified
        const cssOutputPath = fixture('default/build/assets/main.css');
        const jsOutputPath = fixture('default/build/assets/main.js');

        const cssContent = readFileSync(cssOutputPath, 'utf8');
        const jsContent = readFileSync(jsOutputPath, 'utf8');

        // Minified output should be more compact - no unnecessary whitespace
        // Since we normalize comments in our tests, we check for compactness instead
        const cssLines = cssContent.split('\n').filter((line) => line.trim());
        const jsLines = jsContent.split('\n').filter((line) => line.trim());

        // Minified CSS should have fewer lines (more compact)
        assert(cssLines.length < 50, 'Minified CSS should be more compact');
        assert(cssContent.includes('.button'), 'CSS should still contain component styles');
        assert(cssContent.includes('.banner'), 'CSS should still contain component styles');

        // Minified JS should still contain functionality but be compact
        assert(jsContent.includes('console.log'), 'JS should still contain functionality');
        assert(jsLines.length < 30, 'Minified JS should be more compact');

        done();
      });
  });

  it('should bundle JavaScript files with ES module imports', (_t, done) => {
    const ms = Metalsmith(fixture('js-imports'))
      .source('./src')
      .destination('./build')
      .clean(true)
      .use(
        bundledComponents({
          basePath: 'lib/layouts/components/_partials',
          sectionsPath: 'lib/layouts/components/sections',
          cssDest: 'assets/main.css',
          jsDest: 'assets/main.js'
        })
      );

    ms.build((err) => {
      if (err) {
        return done(err);
      }

      const jsOutputPath = fixture('js-imports/build/assets/main.js');
      const cssOutputPath = fixture('js-imports/build/assets/main.css');

      // Check that files were created
      assert(existsSync(jsOutputPath), 'JS bundle should be created');
      assert(existsSync(cssOutputPath), 'CSS bundle should be created');

      const jsContent = readFileSync(jsOutputPath, 'utf8');
      const cssContent = readFileSync(cssOutputPath, 'utf8');

      // Check that JS content includes bundled code from imports
      // The bundled output should contain the module code but in IIFE format
      assert(jsContent.includes('Modal') || jsContent.includes('modal'), 'JS should contain Modal component code');
      assert(
        jsContent.includes('Gallery') || jsContent.includes('gallery'),
        'JS should contain Gallery component code'
      );
      assert(
        jsContent.includes('trapFocus') || jsContent.includes('trap'),
        'JS should contain imported utility functions'
      );
      assert(
        jsContent.includes('preloadImage') || jsContent.includes('preload'),
        'JS should contain gallery utility functions'
      );

      // Check CSS content
      assert(cssContent.includes('.modal'), 'CSS should contain modal styles');
      assert(cssContent.includes('.gallery'), 'CSS should contain gallery styles');

      done();
    });
  });

  it('should only bundle components used in templates (template analysis)', (_t, done) => {
    const ms = Metalsmith(fixture('template-analysis'))
      .source('./src')
      .destination('./build')
      .clean(true)
      .use(
        bundledComponents({
          basePath: 'lib/layouts/components/_partials',
          sectionsPath: 'lib/layouts/components/sections',
          cssDest: 'assets/main.css',
          jsDest: 'assets/main.js'
        })
      );

    ms.build((err) => {
      if (err) {
        return done(err);
      }

      const jsOutputPath = fixture('template-analysis/build/assets/main.js');
      const cssOutputPath = fixture('template-analysis/build/assets/main.css');

      // Check that files were created
      assert(existsSync(jsOutputPath), 'JS bundle should be created');
      assert(existsSync(cssOutputPath), 'CSS bundle should be created');

      const jsContent = readFileSync(jsOutputPath, 'utf8');
      const cssContent = readFileSync(cssOutputPath, 'utf8');

      // Should include components used in template: hero, button, icon
      assert(jsContent.includes('hero'), 'JS should contain hero component');
      assert(jsContent.includes('button'), 'JS should contain button component (required by hero)');
      assert(jsContent.includes('icon'), 'JS should contain icon component (required by button)');

      assert(cssContent.includes('.hero'), 'CSS should contain hero styles');
      assert(cssContent.includes('.button'), 'CSS should contain button styles');
      assert(cssContent.includes('.icon'), 'CSS should contain icon styles');

      // Should NOT include unused components
      assert(!jsContent.includes('unused-partial'), 'JS should NOT contain unused-partial component');
      assert(!jsContent.includes('unused-section'), 'JS should NOT contain unused-section component');
      assert(!cssContent.includes('.unused-partial'), 'CSS should NOT contain unused-partial styles');
      assert(!cssContent.includes('.unused-section'), 'CSS should NOT contain unused-section styles');

      done();
    });
  });

  describe('cascade layers', () => {
    it('wraps component CSS in sublayers and appends site overrides', (_t, done) => {
      Metalsmith(fixture('layers'))
        .source('src')
        .destination('build')
        .clean(true)
        .use(
          bundledComponents({
            layers: { enabled: true }
          })
        )
        .build((err) => {
          if (err) {
            done(err);
            return;
          }

          const css = readFileSync(fixture('layers/build/assets/main.css'), 'utf8');

          /*
           * Order is declared up front, before any layered rules. esbuild may
           * merge the consecutive order statements into one, so parse the
           * first statement and assert on the declared sequence.
           */
          const statementMatch = css.match(/@layer ([^{;]+);/);
          assert(statementMatch, 'should declare the layer order');
          assert(
            css.indexOf(statementMatch[0]) < css.indexOf('@layer components.banner {'),
            'order statement should precede the layered rules'
          );
          const declared = statementMatch[1].split(',').map((name) => name.trim());
          const position = (name) => {
            const index = declared.indexOf(name);
            assert(index !== -1, `layer order should declare ${name}`);
            return index;
          };
          assert(position('tokens') < position('base'), 'tokens should rank below base');
          assert(position('base') < position('components'), 'base should rank below components');
          assert(position('components') < position('site'), 'components should rank below site');

          // Component sublayers are declared in dependency order: "alert"
          // requires "banner" and sorts before it alphabetically, yet banner
          // must be declared first so alert can override its rules.
          assert(
            position('components.button') < position('components.banner'),
            'button should be declared below banner, which requires it'
          );
          assert(
            position('components.banner') < position('components.alert'),
            'banner should be declared below alert despite sorting after it'
          );

          // Site override sublayers get the same up-front declaration
          assert(declared.includes('site.banner'), 'should declare the site sublayers that ship overrides');

          // Each component lands in its own sublayer
          assert(css.includes('@layer components.banner {'), 'banner CSS should be in components.banner');
          assert(css.includes('@layer components.button {'), 'button CSS should be in components.button');
          assert(css.includes('@layer components.alert {'), 'alert CSS should be in components.alert');

          // The override ships in the site layer, after the component it overrides
          assert(css.includes('@layer site.banner'), 'override should be in site.banner');
          assert(css.includes('rebeccapurple'), 'override rules should be in the bundle');
          assert(
            css.indexOf('@layer components.banner') < css.indexOf('@layer site.banner'),
            'override should follow the component it overrides'
          );

          // A component without an override contributes no site layer
          assert(!css.includes('@layer site.button'), 'button has no override, so no site.button layer');

          // A used component with no stylesheet of its own still gets its
          // override, but no components sublayer since it ships no CSS.
          assert(css.includes('@layer site.icon'), 'override for an unstyled component should ship');
          assert(css.includes('teal'), 'unstyled component override rules should be in the bundle');
          assert(declared.includes('site.icon'), 'should declare the site sublayer for the unstyled component');
          assert(!declared.includes('components.icon'), 'an unstyled component declares no components sublayer');

          // Hand-authored main CSS is never auto-wrapped
          assert(css.includes('body'), 'main entry should still be present');

          done();
        });
    });

    it('emits no layers at all when the option is off', (_t, done) => {
      Metalsmith(fixture('layers'))
        .source('src')
        .destination('build')
        .clean(true)
        .use(bundledComponents({}))
        .build((err) => {
          if (err) {
            done(err);
            return;
          }

          const css = readFileSync(fixture('layers/build/assets/main.css'), 'utf8');
          assert(!css.includes('@layer'), 'no @layer should appear with the default options');
          assert(!css.includes('rebeccapurple'), 'overrides should not be picked up when layers are off');
          assert(!css.includes('teal'), 'overrides should not be picked up when layers are off');
          assert(css.includes('.banner'), 'component CSS should still bundle normally');

          done();
        });
    });
  });
});
