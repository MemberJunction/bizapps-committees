import '@angular/compiler';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MJGlobal } from '@memberjunction/global';
import { BaseDashboardPart } from '@memberjunction/ng-dashboard-viewer';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@mj-biz-apps/common-ng', () => ({
    AddressEditorComponent: class AddressEditorComponentStub {},
    ContactMethodListComponent: class ContactMethodListComponentStub {},
    RelationshipListComponent: class RelationshipListComponentStub {},
}));
vi.mock('@mj-biz-apps/tasks-ng', () => ({
    BizAppsTasksModule: class BizAppsTasksModuleStub {},
    LoadBizAppsTasksClient: (): void => {},
}));
vi.mock('@mj-biz-apps/voting-ng', () => ({
    VotingExplorerBallotComponent: class VotingExplorerBallotComponentStub {},
    LoadBizAppsVotingClient: (): void => {},
}));
vi.mock('@mj-biz-apps/collaboration-ng', () => ({
    CollabSpaceWorkWorkspaceComponent: class CollabSpaceWorkWorkspaceComponentStub {},
}));
vi.mock('@mj-biz-apps/collaboration-ng-widgets', async () => {
    const actual = await vi
        .importActual<typeof import('@mj-biz-apps/collaboration-ng-widgets')>(
            '@mj-biz-apps/collaboration-ng-widgets',
        )
        .catch(() => null);
    if (actual) return actual;
    class BaseSpaceTab {}
    class BaseSpaceOverviewCard {}
    class BaseSpaceTypeUIDriver {}
    return {
        BaseSpaceTab,
        BaseSpaceOverviewCard,
        BaseSpaceTypeUIDriver,
        COLLAB_OPEN_ARTIFACT: Symbol('COLLAB_OPEN_ARTIFACT'),
        CollabSpaceMeetingsTabComponent: class {},
        CollabSpaceLibraryComponent: class {},
        overlayDescriptors: <T extends { key: string; sortKey?: number }>(
            defaults: readonly T[],
            own: readonly T[],
        ) => [...defaults, ...own],
    };
});

import {
    COMMITTEES_UPCOMING_MEETINGS_WIDGET_CLASS,
    CommitteesUpcomingMeetingsWidgetComponent,
    LoadCommitteesClient,
} from '../../public-api';

const WIDGETS_DIR = dirname(fileURLToPath(import.meta.url));
const ANGULAR_PKG_DIR = resolve(WIDGETS_DIR, '../../..');
const REPO_ROOT = resolve(ANGULAR_PKG_DIR, '../..');

function listWidgetSourceFiles(): string[] {
    return readdirSync(WIDGETS_DIR)
        .filter((name) => /\.(?:ts|html|css|scss)$/.test(name) && !name.endsWith('.spec.ts') && !name.endsWith('.test.ts'))
        .map((name) => join(WIDGETS_DIR, name));
}

function listAllWidgetFiles(): string[] {
    return readdirSync(WIDGETS_DIR)
        .filter((name) => /\.(?:ts|html|css|scss)$/.test(name))
        .map((name) => join(WIDGETS_DIR, name));
}

describe('Widgets & Package Hygiene Gate (S1-AC-4)', () => {
    it('enforces strict TypeScript, MJ patterns, FA Solid icons, --mj-* tokens, and prohibited-word hygiene across widgets sources', () => {
        const widgetSources = listWidgetSourceFiles();
        expect(widgetSources.length).toBeGreaterThan(0);

        const prohibitedWord = String.fromCharCode(108, 101, 103, 111);
        const prohibitedWordRegex = new RegExp(prohibitedWord, 'i');
        const storageRegex = new RegExp(['local', 'Storage'].join(''));
        const sessionStorageRegex = new RegExp(['session', 'Storage'].join(''));
        const rawColorRegex = /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\s*\(/i;
        const nonSolidFaRegex = /\bfa-(?:regular|light|thin|duotone|sharp|brands|kit)\b|\bfak\b|\bfa-pro\b/i;

        for (const filePath of widgetSources) {
            const content = readFileSync(filePath, 'utf8');
            expect(content, `${filePath} must not contain 'any'`).not.toMatch(/\bany\b/);
            expect(content, `${filePath} must not contain 'unknown'`).not.toMatch(/\bunknown\b/);
            expect(content, `${filePath} must not call .Get(`).not.toMatch(/\.Get\s*\(/);
            expect(content, `${filePath} must not call .Set(`).not.toMatch(/\.Set\s*\(/);
            expect(content, `${filePath} must not reference localStorage`).not.toMatch(storageRegex);
            expect(content, `${filePath} must not reference sessionStorage`).not.toMatch(sessionStorageRegex);
            expect(content, `${filePath} must not use non-fa-solid icons`).not.toMatch(nonSolidFaRegex);
            expect(content, `${filePath} must not use raw color literals`).not.toMatch(rawColorRegex);
            expect(content, `${filePath} must not use decorative left borders`).not.toMatch(
                /border-left|border-inline-start/i,
            );
            expect(content, `${filePath} must not use window.print`).not.toMatch(/\bwindow\.print\s*\(/);
            expect(content, `${filePath} must not re-export external packages`).not.toMatch(
                /export\s+[\s\S]*?from\s+['"]@(?:memberjunction|mj-biz-apps)\//,
            );
        }

        // Ensure the prohibited word never appears literally anywhere in src/lib/widgets/ (including specs)
        for (const filePath of listAllWidgetFiles()) {
            const content = readFileSync(filePath, 'utf8');
            expect(content, `${filePath} must not contain prohibited term`).not.toMatch(prohibitedWordRegex);
        }

        // Verify FA icon declarations inside widgets sources are fa-solid only
        for (const filePath of widgetSources) {
            const content = readFileSync(filePath, 'utf8');
            const faMatches = content.match(/\bfa-[a-z0-9-]+\b/gi) ?? [];
            if (faMatches.length > 0) {
                expect(faMatches, `${filePath} FA icon classes must start with fa-solid`).toContain('fa-solid');
            }
        }
    });

    it('verifies @angular/* devDependencies in packages/Angular/package.json use ^21.1.3', () => {
        const pkgJsonPath = join(ANGULAR_PKG_DIR, 'package.json');
        const pkgJson = JSON.parse(readFileSync(pkgJsonPath, 'utf8')) as {
            devDependencies?: Record<string, string>;
        };
        const devDeps = pkgJson.devDependencies ?? {};
        const angularDevDeps = Object.entries(devDeps).filter(([name]) => name.startsWith('@angular/'));
        expect(angularDevDeps.length).toBeGreaterThan(0);
        for (const [name, version] of angularDevDeps) {
            expect(version, `devDependencies['${name}'] must be '^21.1.3'`).toBe('^21.1.3');
        }

        // Verify public-api.ts exports the widgets barrel and ClassFactory resolves from LoadCommitteesClient()
        LoadCommitteesClient();
        const reg = MJGlobal.Instance.ClassFactory.GetRegistration(
            BaseDashboardPart,
            COMMITTEES_UPCOMING_MEETINGS_WIDGET_CLASS,
        );
        expect(reg?.SubClass).toBe(CommitteesUpcomingMeetingsWidgetComponent);

        const publicApi = readFileSync(join(ANGULAR_PKG_DIR, 'src/public-api.ts'), 'utf8');
        expect(publicApi).toContain("export * from './lib/widgets/index'");

        const moduleSrc = readFileSync(join(ANGULAR_PKG_DIR, 'src/lib/module.ts'), 'utf8');
        expect(moduleSrc).not.toContain('CommitteesUpcomingMeetingsWidgetComponent');
        expect(moduleSrc).toMatch(
            /import\s*\{[^}]*\bLoadCommitteesWidgets\b[^}]*\}\s*from\s*['"]\.\/widgets\/index['"]/,
        );
        expect(moduleSrc).toContain('LoadCommitteesWidgets();');

        // Verify repo root pnpm-lock.yaml exists
        const lockContent = readFileSync(join(REPO_ROOT, 'pnpm-lock.yaml'), 'utf8');
        expect(lockContent.length).toBeGreaterThan(0);
    });
});
