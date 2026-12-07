#!/usr/bin/env node
/**
 * Deterministic Marketing Screenshot Capture for BizApps Committees 6.3 (`README.md`)
 *
 * Drives `playwright-cli` at 1440x900 HiDPI against a live seeded More Cheese (ICF)
 * MJExplorer instance, asserts 0 console errors on every shot, optimizes PNGs (< 500KB),
 * and writes curated screenshots to `docs/images/readme/` (plus an optional `--mirror` dir).
 *
 * Usage:
 *   pnpm run screenshots:refresh
 *   node scripts/capture-readme-screenshots.mjs --url http://localhost:4207 --out docs/images/readme
 *   node scripts/capture-readme-screenshots.mjs --url http://localhost:4207 --mirror /path/to/dir
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const args = process.argv.slice(2);
const argVal = (flag, fallback = null) => {
    const idx = args.indexOf(flag);
    return idx >= 0 && idx + 1 < args.length ? args[idx + 1] : fallback;
};

const BASE_URL = argVal('--url', 'http://localhost:4207').replace(/\/$/, '');
const OUT_DIR = resolve(argVal('--out', 'docs/images/readme'));
const MIRROR_DIR = argVal('--mirror') ? resolve(argVal('--mirror')) : null;
const SESSION = argVal('--session', 'committees-pw');
const SKIP_CHAT_LLM = args.includes('--skip-chat') || args.includes('--skip-chat-llm');
const ONLY_SHOTS = argVal('--only')
    ? new Set(argVal('--only').split(',').map((s) => Number(s.trim())).filter(Boolean))
    : null;
const shouldRun = (n) => !ONLY_SHOTS || ONLY_SHOTS.has(n);
const WORK_DIR = join(tmpdir(), `pw-committees-work-${process.pid}`);

mkdirSync(OUT_DIR, { recursive: true });
mkdirSync(WORK_DIR, { recursive: true });
if (MIRROR_DIR) mkdirSync(MIRROR_DIR, { recursive: true });

function resolvePlaywrightCli() {
    const which = spawnSync('which', ['playwright-cli'], { encoding: 'utf8' });
    if (which.status === 0 && which.stdout.trim()) return which.stdout.trim();
    const nvmDir = join(homedir(), '.nvm', 'versions', 'node');
    if (existsSync(nvmDir)) {
        for (const ver of readdirSync(nvmDir).sort().reverse()) {
            const candidate = join(nvmDir, ver, 'bin', 'playwright-cli');
            if (existsSync(candidate)) return candidate;
        }
    }
    throw new Error('playwright-cli not found in PATH or ~/.nvm. Install via: npm i -g @playwright/cli');
}

const PW = resolvePlaywrightCli();

function pw(...cmdArgs) {
    const out = execFileSync(PW, [`-s=${SESSION}`, ...cmdArgs], {
        cwd: WORK_DIR,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: 120_000,
    });
    return out;
}

function assertZeroConsoleErrors(label) {
    const out = pw('console', 'error');
    const m = out.match(/Returning (\d+) messages for level "error"/);
    const count = m ? Number(m[1]) : 0;
    if (count > 0) {
        throw new Error(`[${label}] Expected 0 console errors, found ${count}:\n${out}`);
    }
}

async function optimizePng(filePath) {
    const maxBytes = 490 * 1024;
    let size = statSync(filePath).size;
    if (size <= maxBytes) return size;

    // Try sharp (available in MJ workspace) for lossless/high-quality palette PNG compression
    try {
        const req = createRequire(import.meta.url);
        let sharp;
        try {
            sharp = req('sharp');
        } catch {
            sharp = req(resolve(process.cwd(), '../node_modules/sharp'));
        }
        const buf = await sharp(filePath)
            .resize({ width: 2160, withoutEnlargement: true })
            .png({ compressionLevel: 9, palette: true, quality: 90, effort: 8 })
            .toBuffer();
        if (buf.length < size) {
            writeFileSync(filePath, buf);
            size = buf.length;
        }
        if (size > maxBytes) {
            const buf2 = await sharp(filePath)
                .resize({ width: 1440, withoutEnlargement: true })
                .png({ compressionLevel: 9, palette: true, quality: 88, effort: 8 })
                .toBuffer();
            writeFileSync(filePath, buf2);
            size = buf2.length;
        }
    } catch {
        // Fallback: macOS sips resize to 1440w if sharp unavailable
        if (process.platform === 'darwin') {
            spawnSync('sips', ['--resampleWidth', '1440', filePath], { stdio: 'ignore' });
            size = statSync(filePath).size;
        }
    }
    return size;
}

const configPath = join(WORK_DIR, 'pw-config.json');
writeFileSync(
    configPath,
    JSON.stringify({
        browser: {
            contextOptions: {
                viewport: { width: 1440, height: 900 },
                deviceScaleFactor: 2,
            },
        },
    }),
);

const shots = [];

async function recordShot(filename, description) {
    const outPath = join(OUT_DIR, filename);
    const bytes = await optimizePng(outPath);
    if (MIRROR_DIR) {
        copyFileSync(outPath, join(MIRROR_DIR, filename));
    }
    const kb = Math.round(bytes / 1024);
    shots.push({ filename, description, kb });
    console.log(`  ✔ ${filename} (${kb} KB) — ${description}`);
}

async function main() {
    console.log(`\n=== Committees 6.3 README Screenshot Capture (${BASE_URL}) ===`);
    console.log(`Output: ${OUT_DIR}${MIRROR_DIR ? `  (mirror: ${MIRROR_DIR})` : ''}\n`);

    try {
        try { pw('close'); } catch { /* ignore if not open */ }

        // 1. Governance Command Center (/app/mjcommitteemgmt)
        pw('open', `${BASE_URL}/app/mjcommitteemgmt`, `--config=${configPath}`);
        if (shouldRun(1)) {
            pw('run-code', `async page => {
                await page.waitForSelector('command-center, .cc-shell, text=Governance health', { timeout: 25000 }).catch(() => {});
                await page.waitForTimeout(4500);
                await page.screenshot({ path: '${join(OUT_DIR, '01-governance-command-center.png')}', scale: 'device', type: 'png' });
            }`);
            assertZeroConsoleErrors('01-governance-command-center');
            await recordShot('01-governance-command-center.png', 'Governance Command Center — Portfolio Health, Quorum Forecasts & Attention Rail');
        } else {
            pw('run-code', `async page => { await page.waitForTimeout(3000); }`);
        }

        // 2. My Committees Member Home (/app/mjcommittees)
        if (shouldRun(2)) {
            pw('goto', `${BASE_URL}/app/mjcommittees`);
            pw('run-code', `async page => {
                await page.waitForSelector('text=My Committees', { timeout: 20000 }).catch(() => {});
                await page.waitForTimeout(4500);
                await page.screenshot({ path: '${join(OUT_DIR, '02-member-home-my-committees.png')}', scale: 'device', type: 'png' });
            }`);
            assertZeroConsoleErrors('02-member-home-my-committees');
            await recordShot('02-member-home-my-committees.png', 'Member Home (My Committees) — Next Meeting RSVP, Open Ballots & Renewal Intent');
        }

        // 3–7 share the Standards Committee Collaboration Space
        if (shouldRun(3) || shouldRun(4) || shouldRun(5) || shouldRun(6) || shouldRun(7)) {
            pw('goto', `${BASE_URL}/app/collaboration`);
            pw('run-code', `async page => {
                await page.waitForTimeout(4500);
                const std = page.getByText('Standards Committee', { exact: false }).first();
                await std.click();
                await page.waitForTimeout(4000);
                ${shouldRun(3) ? `await page.screenshot({ path: '${join(OUT_DIR, '03-committee-space-overview.png')}', scale: 'device', type: 'png' });` : ''}
            }`);
            if (shouldRun(3)) {
                assertZeroConsoleErrors('03-committee-space-overview');
                await recordShot('03-committee-space-overview.png', 'Committee Space Overview (IsA Collaboration Space) — Hierarchy, Charter & Team Band Risk Radar');
            }
        }

        // 4. Motions & Live Voting Tab (expanded Confidential Two-Thirds e-ballot)
        if (shouldRun(4)) {
            pw('run-code', `async page => {
                await page.getByText('Motions & Ballots', { exact: false }).first().click();
                await page.waitForTimeout(2500);
                const castBtn = page.getByRole('button', { name: /Cast Ballot/i }).first();
                if (await castBtn.isVisible().catch(() => false)) {
                    await castBtn.click();
                    await page.waitForTimeout(2500);
                }
                await page.screenshot({ path: '${join(OUT_DIR, '04-motions-and-live-voting.png')}', scale: 'device', type: 'png' });
            }`);
            assertZeroConsoleErrors('04-motions-and-live-voting');
            await recordShot('04-motions-and-live-voting.png', 'Motions & Live E-Ballots (mj-bizapps-voting) — Confidential Ballot & Roll-Call Tallies');
        }

        // 5. Meetings & Quorum Governance Tab
        if (shouldRun(5)) {
            pw('run-code', `async page => {
                await page.getByText('Meetings', { exact: false }).first().click();
                await page.waitForTimeout(2500);
                await page.screenshot({ path: '${join(OUT_DIR, '05-meetings-quorum-governance.png')}', scale: 'device', type: 'png' });
            }`);
            assertZeroConsoleErrors('05-meetings-quorum-governance');
            await recordShot('05-meetings-quorum-governance.png', 'Meetings & Quorum Governance — Live Session, Scheduled Meetings & Video Join Links');
        }

        // 6. Dual-Band MJ Docs & Minutes Studio (open crisp MJ Docs Slideover!)
        if (shouldRun(6)) {
            pw('run-code', `async page => {
                await page.getByText('Documents', { exact: false }).first().click();
                await page.waitForTimeout(2500);
                const docRow = page.getByText('ICF-STD-202 v2.0', { exact: false }).first();
                if (await docRow.isVisible().catch(() => false)) {
                    await docRow.click();
                    await page.waitForTimeout(2500);
                    const outlineClose = page.locator('.cc-doc-detail button[title*="Close"], .cc-doc-detail .outline-close, .cc-doc-detail [aria-label*="Close outline"]').first();
                    if (await outlineClose.isVisible().catch(() => false)) {
                        await outlineClose.click().catch(() => {});
                        await page.waitForTimeout(500);
                    }
                }
                await page.screenshot({ path: '${join(OUT_DIR, '06-dual-band-mj-docs-studio.png')}', scale: 'device', type: 'png' });
            }`);
            assertZeroConsoleErrors('06-dual-band-mj-docs-studio');
            await recordShot('06-dual-band-mj-docs-studio.png', 'Dual-Band Governance Documents & Minutes (MJ Docs) — Shared vs Team Officer Band');
        }

        // 7. Roster, Terms & Collaboration Seat Sync Tab
        if (shouldRun(7)) {
            pw('run-code', `async page => {
                // Close any open MJ Docs slideover (click the X next to Open External Link, or reload Collaboration Space cleanly)
                const openExt = page.getByRole('button', { name: /Open External Link/i }).first();
                if (await openExt.isVisible().catch(() => false)) {
                    const closeBtn = page.locator('button:has-text("Open External Link") + button').first();
                    if (await closeBtn.isVisible().catch(() => false)) {
                        await closeBtn.click().catch(() => {});
                        await page.waitForTimeout(600);
                    }
                }
                if (await page.getByRole('button', { name: /Open External Link/i }).first().isVisible().catch(() => false)) {
                    await page.goto('${BASE_URL}/app/collaboration', { waitUntil: 'domcontentloaded' });
                    await page.waitForTimeout(3500);
                    await page.getByText('Standards Committee', { exact: false }).first().click();
                    await page.waitForTimeout(3000);
                }
                await page.getByText('Roster & Terms', { exact: false }).first().click();
                await page.waitForTimeout(2500);
                await page.screenshot({ path: '${join(OUT_DIR, '07-roster-terms-seat-sync.png')}', scale: 'device', type: 'png' });
            }`);
            assertZeroConsoleErrors('07-roster-terms-seat-sync');
            await recordShot('07-roster-terms-seat-sync.png', 'Roster, Multi-Year Terms & Automatic Collaboration Seat Sync (Team vs Shared)');
        }

        // 8. Live Chief of Staff AI Governance Briefing (/app/chat)
        if (!SKIP_CHAT_LLM && shouldRun(8)) {
            pw('goto', `${BASE_URL}/app/chat`);
            pw('run-code', `async page => {
                await page.waitForTimeout(4500);
                // If an existing grounded ICF governance briefing is NOT already on screen, send a fresh prompt
                const hasGroundedBriefing = () => {
                    const txt = document.body.innerText || '';
                    const stillWorking = txt.includes('The agent is working') || txt.includes('thinking through');
                    const hasFacts = txt.includes('ICF-STD-202') || txt.includes('Finance, Audit') || txt.includes('Early-Career') || txt.includes('Master Affineur');
                    return !stillWorking && hasFacts && txt.length > 600;
                };
                const existing = await page.evaluate(() => document.body.innerText || '');
                if (existing.includes('The agent is working')) {
                    await page.waitForFunction(hasGroundedBriefing, undefined, { timeout: 90000 }).catch(() => {});
                }
                const alreadyReady = await page.evaluate(hasGroundedBriefing);
                if (!alreadyReady) {
                    // Check if the sidebar has a completed ICF briefing we can open, otherwise run a live prompt
                    const sidebarItem = page.getByText(/ICF Committee/i).first();
                    if (await sidebarItem.isVisible().catch(() => false)) {
                        await sidebarItem.click();
                        await page.waitForTimeout(2500);
                    }
                }
                const readyAfterSidebar = await page.evaluate(hasGroundedBriefing);
                if (!readyAfterSidebar) {
                    const textarea = page.locator('textarea, [contenteditable="true"]').first();
                    if (await textarea.isVisible().catch(() => false)) {
                        await textarea.click();
                        await textarea.fill('Using the Committees & Governance skill, summarize which ICF committees have open motions or upcoming quorum risks this month, and whose terms are expiring. Give a concise executive briefing.');
                        await page.waitForTimeout(400);
                        await textarea.press('Control+Enter').catch(() => {});
                        await page.waitForTimeout(300);
                        const val = await textarea.inputValue().catch(() => '');
                        if (val.length > 10) {
                            await textarea.press('Enter');
                        }
                        await page.waitForTimeout(4000);
                        await page.waitForFunction(() => {
                            const txt = document.body.innerText || '';
                            const stillWorking = txt.includes('The agent is working') || txt.includes('thinking through');
                            const hasGroundedAnswer = txt.includes('ICF-STD-202') || txt.includes('Finance, Audit') || txt.includes('Early-Career') || txt.includes('Master Affineur');
                            return !stillWorking && hasGroundedAnswer;
                        }, undefined, { timeout: 110000 }).catch(() => {});
                        await page.waitForTimeout(2500);
                    }
                }
                // Scroll chat to top of the briefing so the full executive summary + record citations are visible
                await page.evaluate(() => {
                    document.querySelectorAll('.messages-container, .chat-messages, [class*="message-list"], main').forEach((el) => {
                        if (el.scrollHeight > el.clientHeight) el.scrollTop = 0;
                    });
                });
                await page.waitForTimeout(800);
                await page.screenshot({ path: '${join(OUT_DIR, '08-chief-of-staff-ai-governance.png')}', scale: 'device', type: 'png' });
            }`);
            assertZeroConsoleErrors('08-chief-of-staff-ai-governance');
            await recordShot('08-chief-of-staff-ai-governance.png', 'Chief of Staff AI Governance Copilot — Live Grounded ICF Briefing');
        }

        console.log(`\nPASS — Captured ${shots.length} marketing screenshots (0 console errors).\n`);
    } finally {
        try { pw('close'); } catch { /* ignore */ }
    }
}

main().catch((err) => {
    console.error('\n[screenshots:refresh] FAILED:', err);
    process.exit(1);
});
