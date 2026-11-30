import '@angular/compiler';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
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
    COMMITTEES_OPEN_MOTIONS_WIDGET_CLASS,
    COMMITTEES_UPCOMING_MEETINGS_WIDGET_CLASS,
    CommitteesOpenMotionsWidgetComponent,
    CommitteesUpcomingMeetingsWidgetComponent,
    LoadCommitteesClient,
} from '../../../public-api';

const HERE = dirname(fileURLToPath(import.meta.url));
const WIDGETS_DIR = resolve(HERE, '..');
const ANGULAR_PKG_DIR = resolve(WIDGETS_DIR, '../../..');
const REPO_ROOT = resolve(ANGULAR_PKG_DIR, '../..');

function listWidgetSourceFiles(): string[] {
    return readdirSync(WIDGETS_DIR)
        .filter((name) => /\.(?:ts|html|css|scss)$/.test(name))
        .map((name) => join(WIDGETS_DIR, name));
}

describe('Widgets Registration, Changeset & Package Hygiene (S1-AC-1..S1-AC-5)', () => {
    it('retains both pluggable widgets via LoadCommitteesClient() without adding them to NgModule declarations/exports', () => {
        LoadCommitteesClient();

        const meetingsReg = MJGlobal.Instance.ClassFactory.GetRegistration(
            BaseDashboardPart,
            COMMITTEES_UPCOMING_MEETINGS_WIDGET_CLASS,
        );
        expect(meetingsReg?.SubClass).toBe(CommitteesUpcomingMeetingsWidgetComponent);

        const motionsReg = MJGlobal.Instance.ClassFactory.GetRegistration(
            BaseDashboardPart,
            COMMITTEES_OPEN_MOTIONS_WIDGET_CLASS,
        );
        expect(motionsReg?.SubClass).toBe(CommitteesOpenMotionsWidgetComponent);

        const publicApi = readFileSync(join(ANGULAR_PKG_DIR, 'src/public-api.ts'), 'utf8');
        expect(publicApi).toContain("export * from './lib/widgets/index'");

        const moduleSrc = readFileSync(join(ANGULAR_PKG_DIR, 'src/lib/module.ts'), 'utf8');
        expect(moduleSrc).not.toContain('CommitteesUpcomingMeetingsWidgetComponent');
        expect(moduleSrc).not.toContain('CommitteesOpenMotionsWidgetComponent');
        expect(moduleSrc).toContain("import { LoadCommitteesWidgets } from './widgets/index'");
        expect(moduleSrc).toContain('LoadCommitteesWidgets();');
    });

    it('enforces zero cross-package re-exports and zero raw color/any/unknown/.Get()/.Set() violations across widget sources', () => {
        const files = listWidgetSourceFiles();
        expect(files.length).toBeGreaterThan(0);

        const rawColorRegex = /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\s*\(/i;
        for (const filePath of files) {
            const content = readFileSync(filePath, 'utf8');
            expect(content, `${filePath} any`).not.toMatch(/\bany\b/);
            expect(content, `${filePath} unknown`).not.toMatch(/\bunknown\b/);
            expect(content, `${filePath} .Get(`).not.toMatch(/\.Get\s*\(/);
            expect(content, `${filePath} .Set(`).not.toMatch(/\.Set\s*\(/);
            expect(content, `${filePath} localStorage`).not.toMatch(/\blocalStorage\b/);
            expect(content, `${filePath} sessionStorage`).not.toMatch(/\bsessionStorage\b/);
            expect(content, `${filePath} raw color`).not.toMatch(rawColorRegex);
            expect(content, `${filePath} border-left`).not.toMatch(/border-left|border-inline-start/i);
            expect(content, `${filePath} window.print`).not.toMatch(/\bwindow\.print\s*\(/);
            expect(content, `${filePath} cross-pkg re-export`).not.toMatch(
                /export\s+[\s\S]*?from\s+['"]@(?:memberjunction|mj-biz-apps)\//,
            );
        }
    });

    it('verifies the slice changeset exists for @mj-biz-apps/committees-ng (S1-AC-5)', () => {
        const changesetPath = join(REPO_ROOT, '.changeset/s6-committees-pluggable-widgets.md');
        expect(existsSync(changesetPath)).toBe(true);
        const changesetContent = readFileSync(changesetPath, 'utf8');
        expect(changesetContent).toContain('"@mj-biz-apps/committees-ng"');
    });
});
