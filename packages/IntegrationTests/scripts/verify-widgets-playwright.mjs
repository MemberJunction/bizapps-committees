#!/usr/bin/env node
/**
 * Headless Chromium Playwright Verifier for Committees Pluggable Dashboard Widgets.
 *
 * Bundles the real compiled Ivy Angular components (`CommitteesUpcomingMeetingsWidgetComponent`
 * and `CommitteesOpenMotionsWidgetComponent`) together with `@memberjunction/ui-primitives-core`
 * stylesheets (`tokens.css` + `primitives.css`) and local `@fortawesome/fontawesome-free` CSS/fonts,
 * mounts both widgets across every declared `supportedSurfaces` entry (plus responsive 390x844
 * mobile home viewports), captures PNG screenshots, and asserts:
 *   - 0 `pageerror` events and 0 `console` error messages
 *   - Frameless `<mj-surface Level="bare" [Frameless]="true" Padding="none">` geometry
 *   - Resolved `--mj-*` CSS design tokens & zero colored left borders
 *   - FontAwesome CSS loaded with rendered widget header icon & non-zero layout bounding boxes
 *   - Zero horizontal overflow on desktop (1440x900), compact (420x680), and mobile (390x844)
 *
 * Usage:
 *   node packages/IntegrationTests/scripts/verify-widgets-playwright.mjs [--out <dir>]
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, '../../..');
const WORKSPACE_ROOT = resolve(REPO_ROOT, '../..');

function parseOutDir(argv) {
    const idx = argv.indexOf('--out');
    if (idx >= 0 && argv[idx + 1]) {
        return resolve(argv[idx + 1]);
    }
    return join(tmpdir(), `committees-widget-screenshots-${process.pid}`);
}

const OUT_DIR = parseOutDir(process.argv.slice(2));
mkdirSync(OUT_DIR, { recursive: true });

function resolvePackageDir(pkgCandidates) {
    for (const candidate of pkgCandidates) {
        if (existsSync(candidate)) {
            return candidate;
        }
    }
    throw new Error(`Could not locate required asset in candidates:\n  ${pkgCandidates.join('\n  ')}`);
}

async function loadEsbuild() {
    const candidates = [
        resolve(REPO_ROOT, 'node_modules/esbuild/lib/main.js'),
        resolve(REPO_ROOT, '../node_modules/esbuild/lib/main.js'),
        resolve(WORKSPACE_ROOT, 'node_modules/.pnpm/esbuild@0.28.2/node_modules/esbuild/lib/main.js'),
    ];
    for (const candidate of candidates) {
        if (existsSync(candidate)) {
            return import(pathToFileURL(candidate).href);
        }
    }
    throw new Error(`Could not locate esbuild in candidates: ${candidates.join(', ')}`);
}

async function loadPlaywright() {
    const candidates = [
        resolve(REPO_ROOT, 'node_modules/playwright/index.mjs'),
        resolve(REPO_ROOT, '../node_modules/playwright/index.mjs'),
        resolve(WORKSPACE_ROOT, 'node_modules/.pnpm/playwright@1.58.1/node_modules/playwright/index.mjs'),
    ];
    for (const candidate of candidates) {
        if (existsSync(candidate)) {
            return import(pathToFileURL(candidate).href);
        }
    }
    throw new Error(`Could not locate playwright in candidates: ${candidates.join(', ')}`);
}

function resolvePrimitivesStylesDir() {
    return resolvePackageDir([
        resolve(REPO_ROOT, 'node_modules/@memberjunction/ui-primitives-core/styles'),
        resolve(REPO_ROOT, '../node_modules/@memberjunction/ui-primitives-core/styles'),
        resolve(WORKSPACE_ROOT, 'node_modules/@memberjunction/ui-primitives-core/styles'),
        resolve(WORKSPACE_ROOT, 'MJ/packages/UI/primitives-core/styles'),
    ]);
}

function resolveFontAwesomeDir() {
    return resolvePackageDir([
        resolve(REPO_ROOT, 'node_modules/@fortawesome/fontawesome-free'),
        resolve(REPO_ROOT, '../node_modules/@fortawesome/fontawesome-free'),
        resolve(WORKSPACE_ROOT, 'node_modules/.pnpm/@fortawesome+fontawesome-free@6.7.2/node_modules/@fortawesome/fontawesome-free'),
    ]);
}

async function buildWidgetHarnessBundle(tempDir) {
    const esbuild = await loadEsbuild();
    const angularDistEntry = resolve(REPO_ROOT, 'packages/Angular/dist/lib/widgets/index.js');
    if (!existsSync(angularDistEntry)) {
        throw new Error(`Compiled widgets entry not found at ${angularDistEntry}. Run 'pnpm --filter @mj-biz-apps/committees-ng build' first.`);
    }

    const req = createRequire(import.meta.url);
    const resolvePaths = [resolve(REPO_ROOT, 'packages/Angular'), REPO_ROOT, WORKSPACE_ROOT];
    const angularSingletonPlugin = {
        name: 'angular-singleton-resolver',
        setup(build) {
            build.onResolve({ filter: /^(?:@angular\/(?:core|common|compiler|platform-browser)|rxjs)(?:\/.*)?$/ }, (args) => ({
                path: req.resolve(args.path, { paths: resolvePaths }),
            }));
        },
    };

    const entrySource = `
import '@angular/compiler';
import {
    ApplicationRef,
    ChangeDetectorRef,
    createComponent,
    EnvironmentInjector,
    provideZonelessChangeDetection,
} from '@angular/core';
import { createApplication } from '@angular/platform-browser';
import { Metadata, SetProvider } from '@memberjunction/core';
import { NavigationService } from '@memberjunction/ng-shared';
import {
    COMMITTEES_MEETINGS_ENTITY,
    COMMITTEES_MOTIONS_ENTITY,
    COMMITTEES_OPEN_MOTIONS_WIDGET_METADATA,
    COMMITTEES_UPCOMING_MEETINGS_WIDGET_METADATA,
    CommitteesOpenMotionsWidgetComponent,
    CommitteesUpcomingMeetingsWidgetComponent,
    LoadCommitteesWidgets,
} from ${JSON.stringify(angularDistEntry)};

const now = Date.now();
const day = 86_400_000;
const hour = 3_600_000;

const SEEDED_MEETINGS = [
    {
        ID: '20000000-0000-4000-8000-000000000013',
        Name: 'Budget amendment working session',
        StartsAt: new Date(now + 4 * hour).toISOString(),
        EndsAt: new Date(now + 5 * hour).toISOString(),
        TimeZone: 'America/New_York',
        Status: 'InProgress',
        LocationType: 'Virtual',
        Location: null,
        VideoJoinURL: 'https://example.test/live',
        Type: 'Finance Committee',
    },
    {
        ID: '20000000-0000-4000-8000-000000000004',
        Name: 'Fall recruitment working session',
        StartsAt: new Date(now + 2 * day).toISOString(),
        EndsAt: new Date(now + 2 * day + hour).toISOString(),
        TimeZone: 'America/New_York',
        Status: 'Scheduled',
        LocationType: 'Virtual',
        Location: null,
        VideoJoinURL: 'https://example.test/mem',
        Type: 'Membership Committee',
    },
    {
        ID: '20000000-0000-4000-8000-000000000002',
        Name: 'Q2 close',
        StartsAt: new Date(now + 3 * day).toISOString(),
        EndsAt: new Date(now + 3 * day + hour).toISOString(),
        TimeZone: 'America/New_York',
        Status: 'Scheduled',
        LocationType: 'Virtual',
        Location: null,
        VideoJoinURL: 'https://example.test/fin',
        Type: 'Finance Committee',
    },
    {
        ID: '20000000-0000-4000-8000-000000000003',
        Name: 'Internal controls walkthrough',
        StartsAt: new Date(now + 4 * day).toISOString(),
        EndsAt: new Date(now + 4 * day + hour).toISOString(),
        TimeZone: 'America/New_York',
        Status: 'Scheduled',
        LocationType: 'Hybrid',
        Location: 'Board Room 204',
        VideoJoinURL: 'https://example.test/aud',
        Type: 'Audit Committee',
    },
    {
        ID: '20000000-0000-4000-8000-000000000010',
        Name: 'Round 2 calibration',
        StartsAt: new Date(now + 5 * day).toISOString(),
        EndsAt: new Date(now + 5 * day + hour).toISOString(),
        TimeZone: 'America/New_York',
        Status: 'Scheduled',
        LocationType: 'InPerson',
        Location: 'Blue Cypress Press, Board Room',
        VideoJoinURL: null,
        Type: 'Abstract Review Committee',
    },
    {
        ID: '20000000-0000-4000-8000-000000000007',
        Name: 'Site visit dry-run',
        StartsAt: new Date(now + 10 * day).toISOString(),
        EndsAt: new Date(now + 10 * day + 2 * hour).toISOString(),
        TimeZone: 'America/New_York',
        Status: 'Postponed',
        LocationType: 'Hybrid',
        Location: 'Conference Center',
        VideoJoinURL: 'https://example.test/prog',
        Type: 'Program Committee',
    },
];

const SEEDED_OPEN_MOTIONS = [
    {
        ID: '30000000-0000-4000-8000-000000000001',
        Name: 'Adopt revised conflict-of-interest policy',
        CommitteeID: '10000000-0000-4000-8000-000000000002',
        Committee: 'Governance Committee',
        MeetingID: null,
        Meeting: null,
        VotingElectionID: '40000000-0000-4000-8000-000000000001',
        Result: 'Pending',
        YesCount: 4,
        NoCount: 0,
        AbstainCount: 1,
        __mj_CreatedAt: new Date(now - 2 * day).toISOString(),
    },
    {
        ID: '30000000-0000-4000-8000-000000000007',
        Name: 'Authorize Q3 reserve liquidity policy',
        CommitteeID: '10000000-0000-4000-8000-000000000001',
        Committee: 'Finance Committee',
        MeetingID: '20000000-0000-4000-8000-000000000002',
        Meeting: 'Q2 close',
        VotingElectionID: '40000000-0000-4000-8000-000000000002',
        Result: 'Pending',
        YesCount: 5,
        NoCount: 1,
        AbstainCount: 0,
        __mj_CreatedAt: new Date(now - 3 * day).toISOString(),
    },
    {
        ID: '30000000-0000-4000-8000-000000000006',
        Name: 'Move the 2027 conference to a hybrid venue',
        CommitteeID: '10000000-0000-4000-8000-000000000005',
        Committee: 'Program Committee',
        MeetingID: null,
        Meeting: null,
        VotingElectionID: null,
        Result: 'Tabled',
        YesCount: 0,
        NoCount: 0,
        AbstainCount: 0,
        __mj_CreatedAt: new Date(now - 5 * day).toISOString(),
    },
];

const entities = [
    {
        Name: COMMITTEES_MEETINGS_ENTITY,
        GetUserPermisions: () => ({ CanRead: true }),
    },
    {
        Name: COMMITTEES_MOTIONS_ENTITY,
        GetUserPermisions: () => ({ CanRead: true }),
    },
];

const browserProvider = {
    CurrentUser: {
        ID: 'C0000001-0000-4000-8000-000000000006',
        Name: 'Avery Staff',
        Email: 'avery.staff@com-world.test',
    },
    Entities: entities,
    EntityByName: (name) => entities.find((e) => e.Name === name),
    RunView: async (params) => {
        if (params.EntityName === COMMITTEES_MEETINGS_ENTITY) {
            return {
                Success: true,
                Results: SEEDED_MEETINGS,
                RowCount: SEEDED_MEETINGS.length,
                TotalRowCount: SEEDED_MEETINGS.length,
                ExecutionTime: 4,
                ErrorMessage: '',
                UserViewRunID: '',
            };
        }
        if (params.EntityName === COMMITTEES_MOTIONS_ENTITY) {
            return {
                Success: true,
                Results: SEEDED_OPEN_MOTIONS,
                AggregateResults: [
                    { expression: "SUM(CASE WHEN Result = 'Pending' THEN 1 ELSE 0 END)", alias: 'PendingCount', value: 2, error: null, index: 0 },
                    { expression: "SUM(CASE WHEN Result = 'Tabled' THEN 1 ELSE 0 END)", alias: 'TabledCount', value: 1, error: null, index: 1 },
                    { expression: 'SUM(CASE WHEN VotingElectionID IS NOT NULL THEN 1 ELSE 0 END)', alias: 'ActiveBallotCount', value: 2, error: null, index: 2 },
                ],
                RowCount: SEEDED_OPEN_MOTIONS.length,
                TotalRowCount: SEEDED_OPEN_MOTIONS.length,
                ExecutionTime: 4,
                ErrorMessage: '',
                UserViewRunID: '',
            };
        }
        return { Success: true, Results: [], RowCount: 0, TotalRowCount: 0, ExecutionTime: 1, ErrorMessage: '', UserViewRunID: '' };
    },
    RunViews: async (list) => Promise.all(list.map((p) => browserProvider.RunView(p))),
};

SetProvider(browserProvider);
LoadCommitteesWidgets();

let appRefPromise = null;
let activeComponentRef = null;

async function ensureApp() {
    if (!appRefPromise) {
        appRefPromise = createApplication({
            providers: [
                provideZonelessChangeDetection(),
                {
                    provide: NavigationService,
                    useValue: {
                        OpenEntityRecord: async () => undefined,
                    },
                },
            ],
        });
    }
    return appRefPromise;
}

window.__COMMITTEES_WIDGET_HARNESS__ = {
    metadata: {
        upcoming: COMMITTEES_UPCOMING_MEETINGS_WIDGET_METADATA,
        motions: COMMITTEES_OPEN_MOTIONS_WIDGET_METADATA,
    },
    async mount(widgetKey, surface, sizeClass, isCompact) {
        const appRef = await ensureApp();
        const hostEl = document.getElementById('widget-mount');
        if (!hostEl) throw new Error('Missing #widget-mount element');

        if (activeComponentRef) {
            activeComponentRef.destroy();
            activeComponentRef = null;
        }
        hostEl.innerHTML = '';

        const headerIcon = document.getElementById('shell-widget-icon');
        const headerTitle = document.getElementById('shell-widget-title');
        const headerSurface = document.getElementById('shell-surface-badge');
        const shellFrame = document.getElementById('shell-frame');
        const meta = widgetKey === 'upcoming'
            ? COMMITTEES_UPCOMING_MEETINGS_WIDGET_METADATA
            : COMMITTEES_OPEN_MOTIONS_WIDGET_METADATA;

        if (headerIcon) headerIcon.className = meta.icon;
        if (headerTitle) headerTitle.textContent = meta.title;
        if (headerSurface) headerSurface.textContent = surface;
        if (shellFrame) shellFrame.setAttribute('data-surface-mode', surface);

        const slotEl = document.createElement('div');
        slotEl.className = 'widget-slot';
        hostEl.appendChild(slotEl);

        const ComponentClass = widgetKey === 'upcoming'
            ? CommitteesUpcomingMeetingsWidgetComponent
            : CommitteesOpenMotionsWidgetComponent;

        const componentRef = createComponent(ComponentClass, {
            environmentInjector: appRef.injector,
            hostElement: slotEl,
        });
        activeComponentRef = componentRef;

        componentRef.setInput('Provider', browserProvider);
        componentRef.setInput('WidgetHostProps', {
            componentRole: 'widget',
            surface,
            placementId: 'pw-smoke-' + widgetKey + '-' + surface,
            sizeClass,
            hostContext: { applicationName: 'Committees', isCompact },
            userSettings: {},
            onOpenRecord: () => undefined,
            onInvokeAction: async () => ({ success: true }),
            onNotify: () => undefined,
            onSaveUserSettings: async () => undefined,
        });
        appRef.attachView(componentRef.hostView);
        appRef.tick();

        const deadline = Date.now() + 5000;
        while ((!componentRef.instance.Summary?.HasLoadedOnce || componentRef.instance.IsLoading) && Date.now() < deadline) {
            await new Promise((r) => setTimeout(r, 30));
        }
        appRef.tick();
        await new Promise((r) => setTimeout(r, 50));
        appRef.tick();
    },
};
`;

    const entryPath = join(tempDir, 'widget-harness-entry.mjs');
    const outPath = join(tempDir, 'widget-harness-bundle.js');
    writeFileSync(entryPath, entrySource, 'utf8');

    await esbuild.build({
        entryPoints: [entryPath],
        bundle: true,
        format: 'esm',
        platform: 'browser',
        target: ['es2022'],
        outfile: outPath,
        absWorkingDir: resolve(REPO_ROOT, 'packages/Angular'),
        nodePaths: [
            resolve(REPO_ROOT, 'packages/Angular/node_modules'),
            resolve(REPO_ROOT, 'node_modules'),
            resolve(WORKSPACE_ROOT, 'node_modules'),
        ],
        logLevel: 'silent',
        plugins: [angularSingletonPlugin],
        define: {
            'process.env.NODE_ENV': '"production"',
        },
    });

    return outPath;
}

function contentTypeFor(filePath) {
    switch (extname(filePath).toLowerCase()) {
        case '.html': return 'text/html; charset=utf-8';
        case '.js':
        case '.mjs': return 'application/javascript; charset=utf-8';
        case '.css': return 'text/css; charset=utf-8';
        case '.woff2': return 'font/woff2';
        case '.woff': return 'font/woff';
        case '.ttf': return 'font/ttf';
        default: return 'application/octet-stream';
    }
}

function buildHostHtml() {
    return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Committees Pluggable Widgets Visual Harness</title>
  <link rel="stylesheet" href="/styles/tokens.css" />
  <link rel="stylesheet" href="/styles/primitives.css" />
  <link rel="stylesheet" href="/fa/css/all.min.css" />
  <style>
    *, *::before, *::after { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      background: var(--mj-bg-canvas);
      color: var(--mj-text-primary);
      font-family: var(--mj-font-family);
    }
    .host-viewport {
      min-height: 100vh;
      padding: var(--mj-space-5);
      display: flex;
      justify-content: center;
      align-items: flex-start;
    }
    .host-frame {
      width: 100%;
      max-width: 680px;
      background: var(--mj-bg-surface);
      border: 1px solid var(--mj-border-default);
      border-radius: var(--mj-radius-lg);
      box-shadow: var(--mj-shadow-sm);
      padding: var(--mj-space-4);
      display: flex;
      flex-direction: column;
      gap: var(--mj-space-3);
    }
    .host-frame[data-surface-mode="tray"],
    .host-frame[data-surface-mode="companion"],
    .host-frame[data-surface-mode="desktop-widget"] {
      max-width: 380px;
      padding: var(--mj-space-3);
    }
    .host-frame-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--mj-space-2);
      padding-bottom: var(--mj-space-2);
      border-bottom: 1px solid var(--mj-border-subtle);
    }
    .host-frame-title {
      display: inline-flex;
      align-items: center;
      gap: var(--mj-space-2);
      font-size: var(--mj-text-sm);
      font-weight: var(--mj-font-semibold);
      color: var(--mj-text-primary);
    }
    .host-frame-title i {
      color: var(--mj-brand-primary);
      font-size: var(--mj-icon-size-sm);
    }
    .host-surface-pill {
      font-size: var(--mj-text-xs);
      font-weight: var(--mj-font-medium);
      color: var(--mj-text-secondary);
      background: var(--mj-bg-surface-sunken);
      border: 1px solid var(--mj-border-default);
      border-radius: var(--mj-radius-pill);
      padding: 2px 8px;
    }
    @media (max-width: 600px) {
      .host-viewport {
        padding: var(--mj-space-3);
      }
      .host-frame {
        max-width: 100%;
        padding: var(--mj-space-3);
      }
    }
  </style>
</head>
<body>
  <main class="host-viewport">
    <section id="shell-frame" class="host-frame" data-surface-mode="home">
      <header class="host-frame-header">
        <span class="host-frame-title">
          <i id="shell-widget-icon" class="fa-solid fa-calendar-days" aria-hidden="true"></i>
          <span id="shell-widget-title">Upcoming Meetings</span>
        </span>
        <span id="shell-surface-badge" class="host-surface-pill">home</span>
      </header>
      <div id="widget-mount"></div>
    </section>
  </main>
  <script type="module" src="/app.js"></script>
</body>
</html>`;
}

async function startStaticServer(bundlePath, primitivesDir, faDir) {
    const html = buildHostHtml();
    const bundleBytes = readFileSync(bundlePath);

    const server = http.createServer((req, res) => {
        const urlPath = (req.url ?? '/').split('?')[0];
        if (urlPath === '/' || urlPath === '/index.html') {
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(html);
            return;
        }
        if (urlPath === '/app.js') {
            res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
            res.end(bundleBytes);
            return;
        }
        if (urlPath === '/styles/tokens.css' || urlPath === '/styles/primitives.css') {
            const file = join(primitivesDir, urlPath.replace('/styles/', ''));
            res.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8' });
            res.end(readFileSync(file));
            return;
        }
        if (urlPath.startsWith('/fa/')) {
            const rel = urlPath.replace('/fa/', '');
            const file = resolve(faDir, rel);
            if (!file.startsWith(faDir) || !existsSync(file)) {
                res.writeHead(404);
                res.end('Not found');
                return;
            }
            res.writeHead(200, { 'Content-Type': contentTypeFor(file) });
            res.end(readFileSync(file));
            return;
        }
        res.writeHead(404);
        res.end('Not found');
    });

    await new Promise((resolveListen) => server.listen(0, '127.0.0.1', resolveListen));
    const address = server.address();
    if (!address || typeof address === 'string') {
        throw new Error('Failed to bind local widget verification server');
    }
    return { server, baseUrl: `http://127.0.0.1:${address.port}` };
}

const CASES = [
    { widgetKey: 'upcoming', surface: 'home', sizeClass: 'md', isCompact: false, viewport: { width: 1440, height: 900 }, file: 'upcoming-meetings-home.png' },
    { widgetKey: 'upcoming', surface: 'dashboard', sizeClass: 'md', isCompact: false, viewport: { width: 1440, height: 900 }, file: 'upcoming-meetings-dashboard.png' },
    { widgetKey: 'upcoming', surface: 'tray', sizeClass: 'sm', isCompact: true, viewport: { width: 420, height: 680 }, file: 'upcoming-meetings-tray.png' },
    { widgetKey: 'upcoming', surface: 'companion', sizeClass: 'sm', isCompact: true, viewport: { width: 420, height: 680 }, file: 'upcoming-meetings-companion.png' },
    { widgetKey: 'upcoming', surface: 'home', sizeClass: 'md', isCompact: false, viewport: { width: 390, height: 844 }, file: 'upcoming-meetings-home-mobile-responsive.png' },
    { widgetKey: 'motions', surface: 'home', sizeClass: 'md', isCompact: false, viewport: { width: 1440, height: 900 }, file: 'open-motions-home.png' },
    { widgetKey: 'motions', surface: 'dashboard', sizeClass: 'md', isCompact: false, viewport: { width: 1440, height: 900 }, file: 'open-motions-dashboard.png' },
    { widgetKey: 'motions', surface: 'desktop-widget', sizeClass: 'sm', isCompact: true, viewport: { width: 420, height: 680 }, file: 'open-motions-desktop-widget.png' },
    { widgetKey: 'motions', surface: 'home', sizeClass: 'md', isCompact: false, viewport: { width: 390, height: 844 }, file: 'open-motions-home-mobile-responsive.png' },
];

async function main() {
    const tempDir = mkdtempSync(join(tmpdir(), 'committees-pw-widgets-'));
    let serverInfo = null;
    let browser = null;

    try {
        const bundlePath = await buildWidgetHarnessBundle(tempDir);
        const primitivesDir = resolvePrimitivesStylesDir();
        const faDir = resolveFontAwesomeDir();
        serverInfo = await startStaticServer(bundlePath, primitivesDir, faDir);

        const pw = await loadPlaywright();
        browser = await pw.chromium.launch({ headless: true });

        const pageErrors = [];
        const consoleErrors = [];
        const results = [];

        const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
        const page = await context.newPage();

        page.on('pageerror', (err) => {
            const msg = String(err?.stack ?? err?.message ?? err);
            pageErrors.push(msg);
            console.error('[browser pageerror]', msg);
        });
        page.on('console', (msg) => {
            if (msg.type() === 'error') {
                const txt = msg.text();
                consoleErrors.push(txt);
                console.error('[browser console.error]', txt);
            }
        });

        await page.goto(serverInfo.baseUrl, { waitUntil: 'networkidle' });
        await page.waitForFunction(() => Boolean(window.__COMMITTEES_WIDGET_HARNESS__), undefined, { timeout: 15_000 });

        for (const testCase of CASES) {
            await page.setViewportSize(testCase.viewport);
            await page.evaluate(
                async ({ widgetKey, surface, sizeClass, isCompact }) => {
                    await window.__COMMITTEES_WIDGET_HARNESS__.mount(widgetKey, surface, sizeClass, isCompact);
                },
                testCase,
            );
            try {
                await page.waitForSelector('mj-surface[data-surface]', { timeout: 10_000 });
            } catch (err) {
                const debugHtml = await page.evaluate(() => ({
                    mountHtml: document.getElementById('widget-mount')?.innerHTML ?? null,
                    surfaceBox: document.querySelector('mj-surface')?.getBoundingClientRect() ?? null,
                }));
                throw new Error(`Widget mount inspection failed for ${testCase.file}: ${JSON.stringify(debugHtml)}; original: ${err.message}`);
            }
            await page.waitForFunction(() => document.fonts.status === 'loaded', { timeout: 10_000 });

            const inspection = await page.evaluate(() => {
                const surfaceEl = document.querySelector('mj-surface');
                const statTile = document.querySelector('mj-stat-tile');
                const listCard = document.querySelector('mj-card.cuw-list-card, mj-card.comw-list-card');
                const rows = [...document.querySelectorAll('mj-row')];
                const iconEl = document.getElementById('shell-widget-icon');
                const rootStyle = getComputedStyle(document.documentElement);
                const surfaceStyle = surfaceEl ? getComputedStyle(surfaceEl) : null;
                const cardStyle = listCard ? getComputedStyle(listCard) : null;
                const iconStyle = iconEl ? getComputedStyle(iconEl) : null;
                const surfaceRect = surfaceEl?.getBoundingClientRect();
                const overflowPx = document.documentElement.scrollWidth - window.innerWidth;

                return {
                    surfaceAttr: surfaceEl?.getAttribute('data-surface') ?? null,
                    isFrameless: surfaceEl?.classList.contains('mj-surface-frameless') ?? false,
                    isBare: surfaceEl?.classList.contains('mj-surface-bare') ?? false,
                    surfaceBg: surfaceStyle?.backgroundColor ?? '',
                    surfaceBorderWidth: surfaceStyle?.borderTopWidth ?? '',
                    surfacePadding: surfaceStyle?.paddingTop ?? '',
                    surfaceWidth: surfaceRect ? Math.round(surfaceRect.width) : 0,
                    surfaceHeight: surfaceRect ? Math.round(surfaceRect.height) : 0,
                    hasStatTile: Boolean(statTile && statTile.getBoundingClientRect().height > 0),
                    hasMetricCard: Boolean(document.querySelector('mj-card.cuw-metric-card, mj-card.comw-metric-card')),
                    rowCount: rows.length,
                    cardLeftBorderWidth: cardStyle?.borderLeftWidth ?? '',
                    cardBorderColor: cardStyle?.borderLeftColor ?? '',
                    cardTopBorderColor: cardStyle?.borderTopColor ?? '',
                    tokenBgSurface: rootStyle.getPropertyValue('--mj-bg-surface').trim(),
                    tokenTextPrimary: rootStyle.getPropertyValue('--mj-text-primary').trim(),
                    tokenBrandPrimary: rootStyle.getPropertyValue('--mj-brand-primary').trim(),
                    faFontLoaded: (iconStyle?.fontFamily ?? '').toLowerCase().includes('font awesome'),
                    overflowPx,
                    rawMarkdownLeak: /\*\*[^*]+\*\*|^\s*#{1,6}\s/m.test(document.body.innerText),
                };
            });

            if (!inspection.isFrameless || !inspection.isBare) {
                throw new Error(`[${testCase.file}] Expected frameless bare mj-surface, got ${JSON.stringify(inspection)}`);
            }
            if (inspection.surfaceBorderWidth !== '0px') {
                throw new Error(`[${testCase.file}] Expected 0px frameless border, got ${inspection.surfaceBorderWidth}`);
            }
            if (!inspection.hasStatTile || inspection.rowCount < 1 || inspection.surfaceHeight <= 0) {
                throw new Error(`[${testCase.file}] Missing rendered widget content: ${JSON.stringify(inspection)}`);
            }
            if (!inspection.tokenBgSurface || !inspection.tokenTextPrimary || !inspection.tokenBrandPrimary) {
                throw new Error(`[${testCase.file}] --mj-* theme tokens not resolved: ${JSON.stringify(inspection)}`);
            }
            if (!inspection.faFontLoaded) {
                throw new Error(`[${testCase.file}] FontAwesome icon font not loaded: ${JSON.stringify(inspection)}`);
            }
            if (inspection.overflowPx > 1) {
                throw new Error(`[${testCase.file}] Horizontal overflow detected (${inspection.overflowPx}px)`);
            }
            if (inspection.rawMarkdownLeak) {
                throw new Error(`[${testCase.file}] Raw Markdown leak detected in rendered DOM`);
            }
            if (inspection.cardBorderColor !== inspection.cardTopBorderColor) {
                throw new Error(`[${testCase.file}] Unexpected left accent border color (${inspection.cardBorderColor} vs ${inspection.cardTopBorderColor})`);
            }

            const screenshotPath = join(OUT_DIR, testCase.file);
            await page.locator('#shell-frame').screenshot({ path: screenshotPath });
            results.push({
                ...testCase,
                screenshotPath,
                inspection,
            });
        }

        if (pageErrors.length > 0 || consoleErrors.length > 0) {
            throw new Error(
                `Headless Chromium reported errors: pageErrors=${JSON.stringify(pageErrors)}, consoleErrors=${JSON.stringify(consoleErrors)}`,
            );
        }

        console.log(
            JSON.stringify(
                {
                    passed: true,
                    pageErrors: pageErrors.length,
                    consoleErrors: consoleErrors.length,
                    outDir: OUT_DIR,
                    cases: results.map((r) => ({
                        widgetKey: r.widgetKey,
                        surface: r.surface,
                        viewport: `${r.viewport.width}x${r.viewport.height}`,
                        screenshotPath: r.screenshotPath,
                        rowCount: r.inspection.rowCount,
                        hasStatTile: r.inspection.hasStatTile,
                        hasMetricCard: r.inspection.hasMetricCard,
                        isFrameless: r.inspection.isFrameless,
                        faFontLoaded: r.inspection.faFontLoaded,
                        overflowPx: r.inspection.overflowPx,
                    })),
                },
                null,
                2,
            ),
        );
    } finally {
        if (browser) await browser.close().catch(() => undefined);
        if (serverInfo?.server) serverInfo.server.close();
        rmSync(tempDir, { recursive: true, force: true });
    }
}

await main();
