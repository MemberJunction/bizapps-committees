import { createRequire } from 'node:module';
import { defineConfig } from 'vitest/config';

const require = createRequire(import.meta.url);

// Pin Angular framework packages to a single module instance across Vitest.
// In multi-repo pnpm workspaces (such as CI's `mj-next-workspace` where `@memberjunction/ng-shared`
// resolves from sibling `MJ/` with a different peer-dependency hash for `@angular/core`),
// unaliased imports load two separate `@angular/core` instances with distinct `_currentInjector`
// singletons, causing `runInInjectionContext` + `BaseResourceComponent`'s `inject(NavigationService)`
// to throw NG0203.
const SINGLETON_ANGULAR_PACKAGES = [
  '@angular/core',
  '@angular/core/testing',
  '@angular/common',
  '@angular/compiler',
  '@angular/forms',
  '@angular/platform-browser',
  '@angular/platform-browser/testing',
  '@angular/router',
] as const;

function resolveInteractiveComponentTypesEntry(): string {
  try {
    const dashboardViewerRequire = createRequire(
      require.resolve('@memberjunction/ng-dashboard-viewer/package.json'),
    );
    return dashboardViewerRequire.resolve('@memberjunction/interactive-component-types');
  } catch {
    return require.resolve('@memberjunction/interactive-component-types');
  }
}

function buildExactAliases(packages: readonly string[]): Array<{ find: RegExp; replacement: string }> {
  const aliases = packages.map((pkg) => ({
    find: new RegExp(`^${pkg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`),
    replacement: require.resolve(pkg),
  }));
  aliases.push({
    find: /^@memberjunction\/interactive-component-types$/,
    replacement: resolveInteractiveComponentTypesEntry(),
  });
  return aliases;
}

export default defineConfig({
  resolve: {
    alias: buildExactAliases(SINGLETON_ANGULAR_PACKAGES),
    dedupe: [...SINGLETON_ANGULAR_PACKAGES, 'rxjs'],
  },
  test: {
    environment: 'node',
    include: ['src/**/__tests__/**/*.{test,spec}.ts'],
    server: {
      deps: {
        inline: [
          /@memberjunction\/ng-/,
          /@memberjunction\/ui-primitives-core/,
          /@memberjunction\/interactive-component-types/,
          /\/MJ\/packages\/Angular\//,
          /\/MJ\/packages\/UI\//,
          /\/MJ\/packages\/InteractiveComponents\//,
        ],
      },
    },
  },
});
