import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build } from 'esbuild';
import postcss from 'postcss';
import { collectOverrides, layerOrderStatement, sublayerOrderStatement, wrapInLayer } from '../utils/css-layers.js';
import { sortByDependencyOrder } from '../utils/dependency-resolver.js';

/**
 * @typedef {Object} BundledAssets
 * @property {string|null} css - Bundled CSS content or null if no CSS
 * @property {string|null} js - Bundled JavaScript content or null if no JS
 */

/**
 * An esbuild plugin that runs every CSS file esbuild loads through PostCSS.
 *
 * It hooks `onLoad` for `.css`, so the concatenated bundle and each file it
 * pulls in through `@import` are all transformed before esbuild resolves
 * imports and minifies. A PostCSS failure rejects the load, which fails the
 * esbuild build and so the Metalsmith build.
 *
 * @param {Array} postcssPlugins - PostCSS plugins, as accepted by `postcss()`
 * @param {Object} [postcssOptions] - Extra options passed to `processor.process()`
 * @returns {import('esbuild').Plugin} esbuild plugin
 */
function createPostcssPlugin(postcssPlugins, postcssOptions = {}) {
  const processor = postcss(postcssPlugins);

  return {
    name: 'bundled-components-postcss',
    setup(esbuild) {
      esbuild.onLoad({ filter: /\.css$/ }, async (args) => {
        const source = await fs.promises.readFile(args.path, 'utf8');
        const result = await processor.process(source, { ...postcssOptions, from: args.path, to: args.path });

        return {
          contents: result.css,
          loader: 'css',
          warnings: result.warnings().map((warning) => ({ text: warning.toString() }))
        };
      });
    }
  };
}

/**
 * Bundle main entries and components using esbuild with plugins for modern, optimized output
 * - Uses esbuild.build() for full plugin ecosystem support
 * - Runs PostCSS over every loaded CSS file when `postcss.enabled` is set
 * - Merges main entries with component assets into single output files
 * - Processing order: Main entries → Base components → Section components
 * - Supports tree shaking, minification (via minifyOutput flag), and modern JS output
 *
 * @param {Array} baseComponents - Base/partial components
 * @param {Array} sectionComponents - Section components
 * @param {string} projectRoot - Project root directory for resolving paths
 * @param {Object} options - Plugin options including minifyOutput, PostCSS config, etc.
 * @returns {Promise<BundledAssets>} Promise resolving to merged main + component assets
 */
async function bundleWithESBuild(baseComponents, sectionComponents, projectRoot, options) {
  // Use Sets to automatically deduplicate shared CSS/JS files across components
  // Multiple components can reference same utility files (e.g., shared/button.css)
  const cssEntryPoints = new Set();
  const jsEntryPoints = new Set();

  // Which component each CSS file came from, so its rules can be wrapped in a
  // named sublayer. The main entry is absent from this map: it is hand-authored
  // CSS and is never auto-wrapped.
  const cssFileOwner = new Map();

  // Track temp files for cleanup at the end
  const tempFiles = [];

  // Create temp directory for bundling operations
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'metalsmith-bundled-'));

  // Remove all temp files/directories created during bundling. Called on both
  // success and failure so a bundling error never leaks temp files.
  const cleanup = () => {
    tempFiles.forEach((tempPath) => {
      try {
        if (fs.existsSync(tempPath)) {
          const stats = fs.statSync(tempPath);
          if (stats.isDirectory()) {
            // Remove directory and its contents
            fs.rmSync(tempPath, { recursive: true, force: true });
          } else {
            // Remove file
            fs.unlinkSync(tempPath);
          }
        }
      } catch {
        // Silently ignore cleanup errors - they're not critical
      }
    });
  };

  // Add main entries first (if specified)
  // If no main entries are specified, will bundle components only
  if (options.mainCSSEntry) {
    const mainCSSPath = path.resolve(projectRoot, options.mainCSSEntry);
    if (fs.existsSync(mainCSSPath)) {
      cssEntryPoints.add(mainCSSPath);
    }
  }

  if (options.mainJSEntry) {
    const mainJSPath = path.resolve(projectRoot, options.mainJSEntry);
    if (fs.existsSync(mainJSPath)) {
      jsEntryPoints.add(mainJSPath);
    }
  }

  // Collect component files
  // Base components first (for foundational styles), then sections
  const allComponents = [...baseComponents, ...sectionComponents];

  allComponents.forEach((component) => {
    // Add CSS files (Set automatically deduplicates shared dependencies)
    component.styles.forEach((styleFile) => {
      const filePath = path.join(component.path, styleFile);
      if (fs.existsSync(filePath)) {
        cssEntryPoints.add(filePath);
        if (!cssFileOwner.has(filePath)) {
          cssFileOwner.set(filePath, component.name);
        }
      }
    });

    // Add JS files (Set automatically deduplicates shared dependencies)
    component.scripts.forEach((scriptFile) => {
      const filePath = path.join(component.path, scriptFile);
      if (fs.existsSync(filePath)) {
        jsEntryPoints.add(filePath);
      }
    });
  });

  // Configure esbuild plugins for enhanced CSS/JS processing
  const plugins = [];

  // Add PostCSS if configured. With no plugins there is nothing to run, and
  // PostCSS itself warns when asked to process with an empty plugin list.
  const postcssPlugins = options.postcss?.plugins || [];
  if (options.postcss?.enabled && postcssPlugins.length > 0) {
    plugins.push(createPostcssPlugin(postcssPlugins, options.postcss.options));
  }

  // Bundle CSS if we have any CSS files
  let cssContent = null;
  if (cssEntryPoints.size > 0) {
    try {
      // Concatenate all CSS files (main + components) into one temp file
      const cssContents = [];

      for (const cssFile of cssEntryPoints) {
        if (fs.existsSync(cssFile)) {
          const content = fs.readFileSync(cssFile, 'utf8');
          const owner = cssFileOwner.get(cssFile);

          /*
           * With layers on, a component's rules go into components.<name> so
           * a site override in site.<name> beats them regardless of
           * specificity. The main entry has no owner and is never wrapped:
           * it is hand-authored CSS and stays as written.
           */
          if (options.layers?.enabled && owner) {
            cssContents.push(wrapInLayer(`${options.layers.componentsLayer}.${owner}`, content));
          } else {
            cssContents.push(content);
          }
        }
      }

      /*
       * Sublayers rank by declaration order, so components are declared in
       * dependency order: a component's requirements come first and rank
       * lower. A shared base every section requires (a `commons` section)
       * lands lowest and any component that builds on it can override its
       * rules, no matter how the component names happen to sort.
       */
      const bundledNames = new Set(cssFileOwner.values());
      const usedNames = sortByDependencyOrder(allComponents).map((component) => component.name);
      const orderedNames = usedNames.filter((name) => bundledNames.has(name));

      /*
       * Site overrides are appended after every component, each in its own
       * site.<name> sublayer. They ship only for components this build
       * actually uses, the same rule canon CSS follows. A used component
       * that has no stylesheet of its own still gets its override: a site
       * may want to style a component the library ships unstyled.
       */
      let overrideNames = [];
      if (options.layers?.enabled) {
        const overrides = collectOverrides(usedNames, projectRoot, options.layers);
        overrideNames = overrides.map((override) => override.name);
        for (const override of overrides) {
          cssContents.push(wrapInLayer(`${options.layers.siteLayer}.${override.name}`, override.css));
        }
      }

      if (cssContents.length > 0) {
        /*
         * 1. Concatenate main CSS with all component CSS. The layer order
         *    statements go first so precedence comes from configuration and
         *    dependency order rather than from concatenation order.
         */
        const layerStatements = options.layers?.enabled
          ? [
              layerOrderStatement(options.layers.order),
              sublayerOrderStatement(options.layers.componentsLayer, orderedNames),
              sublayerOrderStatement(options.layers.siteLayer, overrideNames)
            ]
          : [];
        const combinedCSS = [...layerStatements, ...cssContents].filter(Boolean).join('\n\n');

        // 2. Copy concatenated CSS to temp directory as main.css
        const tempMainCSS = path.join(tempDir, 'main.css');
        fs.writeFileSync(tempMainCSS, combinedCSS);
        tempFiles.push(tempMainCSS);

        // 3. Copy @import files to temp directory (if main CSS entry exists)
        if (options.mainCSSEntry && cssEntryPoints.size > 0) {
          const mainCSSFile = Array.from(cssEntryPoints)[0]; // Convert Set to array to get first item
          const mainCSSDir = path.dirname(mainCSSFile);

          // Copy all CSS files from the same directory as main.css (for @import './file.css')
          const assetsFiles = fs.readdirSync(mainCSSDir);
          assetsFiles.forEach((file) => {
            if (file.endsWith('.css') && file !== path.basename(mainCSSFile)) {
              fs.copyFileSync(path.join(mainCSSDir, file), path.join(tempDir, file));
              tempFiles.push(path.join(tempDir, file));
            }
          });

          // Also copy styles directory if it exists (for @import './styles/file.css')
          const stylesDir = path.join(mainCSSDir, 'styles');
          if (fs.existsSync(stylesDir)) {
            const tempStylesDir = path.join(tempDir, 'styles');
            fs.mkdirSync(tempStylesDir, { recursive: true });

            const styleFiles = fs.readdirSync(stylesDir);
            styleFiles.forEach((file) => {
              if (file.endsWith('.css')) {
                fs.copyFileSync(path.join(stylesDir, file), path.join(tempStylesDir, file));
                tempFiles.push(path.join(tempStylesDir, file));
              }
            });
          }
        }

        // 4. Process the concatenated CSS with esbuild to resolve @imports and apply minification
        const result = await build({
          entryPoints: [tempMainCSS],
          bundle: true, // Enable bundling to resolve @import statements
          write: false,
          plugins,
          loader: { '.css': 'css' },
          minify: options.minifyOutput === true,
          logLevel: 'silent',
          absWorkingDir: tempDir // Use temp directory where files are copied
        });

        // 5. Extract processed CSS content (ready for output to build directory)
        if (result.outputFiles && result.outputFiles.length > 0) {
          cssContent = result.outputFiles[0].text;
        }

        // 6. Temp directory cleanup happens at the end of the function
      }
    } catch (error) {
      // A genuine bundling failure must fail the build, not silently emit no CSS.
      cleanup();
      throw new Error(`CSS bundling failed: ${error.message}`, { cause: error });
    }
  }

  // Bundle JS if we have any JS files
  let jsContent = null;
  if (jsEntryPoints.size > 0) {
    try {
      // Create a temporary entry file in system temp directory
      // tempDir already created above
      const tempJSEntry = path.join(tempDir, 'entry.js');
      tempFiles.push(tempDir); // Track temp directory for cleanup

      const jsEntryArray = Array.from(jsEntryPoints).filter((file) => fs.existsSync(file));

      // Check if we have any valid JS files
      if (jsEntryArray.length === 0) {
        jsContent = null;
      } else {
        // Separate main entry from component files
        let mainEntryFile = null;
        const componentFiles = [];

        jsEntryArray.forEach((file, index) => {
          const isMainEntry =
            index === 0 && options.mainJSEntry && path.resolve(projectRoot, options.mainJSEntry) === file;

          if (isMainEntry) {
            mainEntryFile = file;
          } else {
            componentFiles.push(file);
          }
        });

        // Create entry file content
        let entryContent = '';

        // Import main entry if it exists
        if (mainEntryFile) {
          entryContent += `// Main entry: ${path.relative(projectRoot, mainEntryFile)}\n`;
          entryContent += `import '${mainEntryFile}';\n\n`;
        }

        // For component files, we need to maintain isolation
        // Since ES modules are already isolated, we just import them
        componentFiles.forEach((file, index) => {
          entryContent += `// Component ${index}: ${path.relative(projectRoot, file)}\n`;
          entryContent += `import '${file}';\n`;
        });

        // Write the entry file with import statements
        fs.writeFileSync(tempJSEntry, entryContent);
        tempFiles.push(tempJSEntry); // Track for cleanup later

        // Verify file was created
        if (!fs.existsSync(tempJSEntry)) {
          throw new Error(`Failed to create temp JS file at ${tempJSEntry}`);
        }

        const result = await build({
          entryPoints: [tempJSEntry],
          bundle: true,
          write: false,
          plugins,
          format: 'iife',
          minify: options.minifyOutput === true,
          target: options.target,
          treeShaking: true,
          logLevel: 'silent',
          absWorkingDir: projectRoot // Set working directory for better path resolution
        });

        // Extract JS from the result
        if (result.outputFiles && result.outputFiles.length > 0) {
          jsContent = result.outputFiles[0].text;
        }

        // Don't clean up here - will clean up all temp files at the end
      }
    } catch (error) {
      // A genuine bundling failure must fail the build, not silently emit no JS.
      cleanup();
      throw new Error(`JS bundling failed: ${error.message}`, { cause: error });
    }
  }

  // Clean up all temp files and directories at the end
  cleanup();

  return {
    css: cssContent,
    js: jsContent
  };
}

export { bundleWithESBuild };
