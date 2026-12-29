// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The browser check of the list of the plan view, run with playwright-cli against a TEMPORARY board. The check
// changes the status of a task and the order of two entries, so the board must stand on a copy of a workspace,
// never on the working one:
//
//   mkdir -p /tmp/board-copy/.asdm
//   cp -R <workspace>/.asdm/workspace <workspace>/.asdm/config.json /tmp/board-copy/.asdm/
//   rm -f /tmp/board-copy/.asdm/workspace/.data/backlogs.lock*
//   cd /tmp/board-copy && node <repository>/skills/asdm-backlogs-skill/scripts/asdm-backlogs.mjs board --port 5281
//   playwright-cli open about:blank && playwright-cli run-code "$(cat <repository>/skills/asdm-backlogs-skill/tests/browser/list-lazy-check.js)"
//
// The result is one JSON line under `### Result`: the measurement and the verdict of every criterion of the
// list (A1 to A7). Two screenshots are written to the directory the command runs from. `npm test` runs the
// `*.test.mjs` files alone, so this file is not part of it.
//
// The plan checked is the one that holds the most requirements. The bigger the workspace, the more the numbers
// say. Measured on 2026-12-29 on one workspace of three requirements and 1,176 rows, with everything open:
// before the list was drawn in batches it held 1,176 rows and 36,136 elements, and opening the first
// requirement again took 215 ms; drawn in batches it holds 100 rows and about 3,100 elements until the user
// scrolls, and the same drawing takes 33 ms. Scrolled to its end it holds the 1,176 rows, none missing.
// `playwright-cli run-code` takes one function alone, so every constant is declared inside it.
async (page) => {
  const BOARD = 'http://localhost:5281/';
  const out = { checks: {}, consoleErrors: [], requests: { tree: [], children: [] } };
  const errors = out.consoleErrors;
  // What the page read of the tree (Plan decision 116): the tree itself — down to the features and the Hotfix entries —, and the entries under entries, as they were opened.
  page.on("response", async (response) => { const path = response.url().replace(/^https?:\/\/[^/]+/, "").split("?")[0]; if (path === "/api/tree") { try { out.requests.tree.push((await response.body()).length); } catch { out.requests.tree.push(-1); } } if (path === "/api/tree/children") out.requests.children.push(response.url().split("?")[1] ?? ""); });
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('pageerror', (error) => errors.push(String(error)));
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BOARD.replace(/\/$/, '') });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(BOARD);
  await page.waitForSelector('article', { timeout: 20000 });
  await page.waitForTimeout(800);
  await page.selectOption('select', 'zh-CN');
  await page.waitForTimeout(800);
  // The plan that holds the most requirements is the one checked.
  // The whole tree, for what the plan holds at every level; the page itself reads the tree down to the features and takes the rest as entries are opened (Plan decision 116).
  const tree = await (await page.request.get(`${BOARD}api/tree?full=1`)).json();
  const planOf = (requirement) => requirement.backlog?.name ?? '';
  const plans = new Map();
  for (const requirement of tree.requirements) plans.set(planOf(requirement), (plans.get(planOf(requirement)) ?? 0) + 1);
  const plan = [...plans.entries()].sort((a, b) => b[1] - a[1])[0][0];
  const planRequirements = tree.requirements.filter((requirement) => planOf(requirement) === plan);
  const findEntry = (code, entries) => { for (const entry of entries) { if (entry.code === code) return entry; const found = findEntry(code, entry.steps ?? entry.tasks ?? []); if (found) return found; } return null; };
  const count = (entries) => entries.reduce((sum, entry) => sum + 1 + count(entry.steps ?? entry.tasks ?? []), 0);
  // What the plan holds with everything open: every requirement, its features and hotfixes, the tasks and steps under them.
  const expected = planRequirements.reduce((sum, requirement) => sum + 1 + count(requirement.features) + count(requirement.hotfixes), 0);
  // The plan view: the plan is selected at the left, the list of its requirements opens at the right with every status shown.
  const openPlanView = async () => {
    await page.evaluate(() => document.querySelector('[data-testid="plan-pane-show"]')?.click());
    await page.waitForTimeout(400);
    await page.evaluate((name) => [...document.querySelectorAll('article')].find((node) => node.textContent.includes(name))?.click(), plan);
    await page.waitForSelector('[data-testid="plan-req-rows"]', { timeout: 20000 });
  };
  const showEveryStatus = async () => {
    await page.click('[data-testid="status-filter-button"]');
    await page.waitForTimeout(400);
    for (const status of ['todo', 'doing', 'blocked', 'cancelled', 'done']) {
      if (!(await page.evaluate((status) => document.querySelector(`[data-testid="status-filter-item"][data-status="${status}"] input`).checked, status))) { await page.click(`[data-testid="status-filter-item"][data-status="${status}"]`); await page.waitForTimeout(400); }
    }
    await page.click('[data-testid="status-filter-button"]');
    await page.waitForTimeout(600);
  };
  await openPlanView();
  await showEveryStatus();
  const view = async (name) => { await page.click('[data-testid="fold-control-button"]'); await page.waitForTimeout(300); await page.click(`[data-testid="fold-control-menu"] [data-view="${name}"]`); await page.waitForTimeout(1200); };
  const measure = () => page.evaluate(() => {
    const list = document.querySelector('[data-testid="plan-req-rows"]');
    const rows = [...list.querySelectorAll('li[data-testid="req-row"], li.item-row, li[data-testid="hidden-children-note"]')];
    // Every row is named by its requirement and its code, for a code is unique inside its requirement alone.
    const keys = rows.map((node) => node.matches('li[data-testid="req-row"]') ? node.dataset.code : node.matches('li[data-testid="hidden-children-note"]') ? `${node.closest('li[data-testid="req-row"]')?.dataset.code}:note` : `${node.closest('li[data-testid="req-row"]')?.dataset.code}:${node.dataset.code}`);
    return { rows: rows.length, nodes: list.querySelectorAll('*').length, lists: list.querySelectorAll('ol.children').length, sentinel: list.querySelectorAll('[data-testid="list-sentinel"]').length, duplicates: keys.filter((key, at) => keys.indexOf(key) !== at).length };
  });
  // The entries under an entry that was opened are read as it opens: the page waits for the lines that say so before it is measured.
  const settled = async () => { for (let round = 0; round < 80 && (await page.evaluate(() => document.querySelectorAll('[data-testid="children-loading"]').length)) > 0; round += 1) await page.waitForTimeout(250); };
  // The entries under an entry that was opened are read as it opens: the page waits for the lines that say so before anything is counted.
  const toBottom = async () => { await page.evaluate(() => { const main = document.querySelector('main'); main.scrollTop = main.scrollHeight; }); await page.waitForTimeout(900); await settled(); };
  const firstRequirement = () => page.evaluate(() => document.querySelector('[data-testid="plan-req-rows"] li[data-testid="req-row"]')?.dataset.code ?? null);

  // A4: a folded node builds no list under it — with every requirement folded the list holds their rows alone.
  await view('all');
  await settled();
  const folded = await measure();
  out.checks.A4 = { ...folded, ok: folded.lists === 0 };

  // A1: with everything open the list is drawn to its first batch alone until the user scrolls.
  await view('none');
  await settled();
  const first = await measure();
  out.checks.A1 = { ...first, ok: first.rows <= 100 && first.nodes <= 5000 && first.sentinel === 1 };
  await page.screenshot({ path: 'list-lazy-check-plan-view.png' });
  // A2: the time of one drawing of the page again while the first batch is drawn: the first requirement is folded and opened again, and the time of each click is taken between two frames. Three rounds are taken and the middle one is kept.
  const redraw = await page.evaluate(async () => {
    const frame = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const one = async () => { const button = document.querySelector('[data-testid="plan-req-rows"] [data-testid="fold"]'); const began = performance.now(); button.click(); await frame(); return performance.now() - began; };
    const rounds = [];
    for (let round = 0; round < 3; round += 1) rounds.push({ foldMs: await one(), openMs: await one() });
    const middle = (key) => Math.round(rounds.map((item) => item[key]).sort((a, b) => a - b)[1]);
    return { rounds: rounds.map((item) => ({ foldMs: Math.round(item.foldMs), openMs: Math.round(item.openMs) })), foldMs: middle('foldMs'), openMs: middle('openMs') };
  });
  out.checks.A2 = { ...redraw, ok: redraw.foldMs <= 50 && redraw.openMs <= 50 };

  // A3: scrolling down draws the list to its end, row by row, without a row missing or doubled; the sentinel is gone then.
  for (let round = 0; round < 40 && (await measure()).sentinel === 1; round += 1) await toBottom();
  const end = await measure();
  out.checks.A3 = { rows: end.rows, expected, nodes: end.nodes, duplicates: end.duplicates, sentinel: end.sentinel, ok: end.rows === expected && end.duplicates === 0 && end.sentinel === 0 };

  // A5: the status of a task changes while the user stands in the middle of the list: the page stands where it stood.
  // Where the page stands: the first line in view and its distance from the top of the page.
  const anchor = () => page.evaluate(() => { const main = document.querySelector('main'); const top = main.getBoundingClientRect().top; const line = [...main.querySelectorAll('[data-testid="plan-req-rows"] .row-main')].find((candidate) => candidate.getBoundingClientRect().bottom > top); return { code: line?.closest('li')?.dataset.code ?? null, offset: line ? Math.round(line.getBoundingClientRect().top - top) : null }; });
  await page.evaluate(() => { const main = document.querySelector('main'); main.scrollTop = main.scrollHeight / 2; });
  await page.waitForTimeout(900);
  const before = await anchor();
  const task = await page.evaluate(() => document.querySelector('[data-testid="plan-req-rows"] li[data-level="task"]')?.dataset.code ?? null);
  const owner = await page.evaluate((code) => document.querySelector(`[data-testid="plan-req-rows"] li[data-level="task"][data-code="${code}"]`)?.closest('li[data-testid="req-row"]')?.dataset.code ?? null, task);
  const original = planRequirements.map((requirement) => findEntry(task, [...requirement.features, ...requirement.hotfixes])).find(Boolean)?.status ?? null;
  const change = (status) => page.evaluate(async ({ code, owner, status }) => { const response = await fetch('/api/status', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, status, req: owner, reason: 'the browser check of the list', force: true }) }); return response.status; }, { code: task, owner, status });
  const changed = await change('blocked');
  await page.waitForTimeout(1800);
  const after = await anchor();
  out.checks.A5 = { task, before, after, status: changed, ok: changed === 200 && before.code === after.code && before.offset !== null && Math.abs(before.offset - after.offset) <= 2 };
  await change(original);
  await page.waitForTimeout(1500);

  // A6: a change of the filter draws the list again from its first batch (the page stands at the top, so nothing more is drawn until the user scrolls); a row dragged down the list is not broken off and the order changes.
  await page.evaluate(() => { const main = document.querySelector('main'); main.scrollTop = 0; });
  await page.waitForTimeout(600);
  await page.click('[data-testid="status-filter-button"]');
  await page.waitForTimeout(300);
  await page.click('[data-testid="status-filter-item"][data-status="cancelled"]');
  await page.waitForTimeout(900);
  const afterFilter = await measure();
  await page.click('[data-testid="status-filter-item"][data-status="cancelled"]');
  await page.waitForTimeout(300);
  await page.click('[data-testid="status-filter-button"]');
  await page.waitForTimeout(600);
  await view('features');
  await page.evaluate(() => { const main = document.querySelector('main'); main.scrollTop = 0; });
  await page.waitForTimeout(600);
  const requirement = await firstRequirement();
  // The features are folded, so the entries at the top of the requirement can be dragged: the first one is dragged past the third.
  const order = () => page.evaluate((code) => [...document.querySelectorAll(`[data-testid="plan-req-rows"] li[data-code="${code}"] > ol.children > li.item-row`)].map((row) => row.dataset.code), requirement);
  const place = async (code) => { const row = page.locator(`[data-testid="plan-req-rows"] li[data-code="${requirement}"] > ol.children > li.item-row[data-code="${code}"]`); await row.scrollIntoViewIfNeeded(); return row.locator(':scope > .row-main .cell-status').boundingBox(); };
  const orderBefore = await order();
  const from = await place(orderBefore[0]);
  const target = await place(orderBefore[2]);
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(200);
  await page.mouse.move(from.x + from.width / 2 - 10, from.y + from.height / 2 + 24, { steps: 6 });
  await page.waitForTimeout(200);
  await page.mouse.move(target.x + target.width / 2, target.y + target.height - 4, { steps: 20 });
  await page.waitForTimeout(400);
  await page.mouse.up();
  await page.waitForTimeout(2000);
  const orderAfter = await order();
  out.checks.A6 = { rowsAfterFilter: afterFilter.rows, orderBefore: orderBefore.slice(0, 4), orderAfter: orderAfter.slice(0, 4), ok: afterFilter.rows <= 110 && orderAfter.indexOf(orderBefore[0]) > orderAfter.indexOf(orderBefore[2]) };
  await page.screenshot({ path: 'list-lazy-check-after-drag.png' });

  // A7: what worked before works still — picking rows, copying them and the export menu, the menu of a row, the cards of the plans, the list of what can be started on the page of an entry, the activity page.
  await view('none');
  await page.evaluate(() => { for (const row of [...document.querySelectorAll('[data-testid="plan-req-rows"] li.item-row')].slice(0, 2)) row.querySelector(':scope > .row-main .cell-status').click(); });
  await page.waitForTimeout(600);
  await toBottom();
  await page.evaluate(() => { const row = [...document.querySelectorAll('[data-testid="plan-req-rows"] li.item-row')].at(-30); row.scrollIntoView({ block: 'center' }); row.querySelector(':scope > .row-main .cell-status').click(); });
  await page.waitForTimeout(600);
  const hint = await page.evaluate(() => document.querySelector('[data-testid="pick-hint"]')?.textContent.trim() ?? null);
  await page.mouse.click(700, 100);
  await page.keyboard.press('Control+c');
  await page.waitForTimeout(800);
  const lines = (await page.evaluate(() => navigator.clipboard.readText())).split('\n');
  await page.evaluate(() => { const main = document.querySelector('main'); main.scrollTop = 0; });
  await page.waitForTimeout(600);
  await page.locator('[data-testid="plan-req-rows"] li.item-row').first().locator(':scope > .row-main [data-testid="row-menu-button"]').click();
  await page.waitForTimeout(500);
  await toBottom();
  const menu = await page.evaluate(() => document.querySelector('[data-testid="row-menu"]') !== null);
  await page.keyboard.press('Escape');
  // The export menu of the plan view opens.
  await page.locator('[data-testid="export-button"]').first().click();
  await page.waitForTimeout(400);
  const exportMenu = await page.evaluate(() => document.querySelectorAll('[data-testid="export-menu"] button').length);
  await page.keyboard.press('Escape');
  // A click on the card of another plan shows the requirements of that plan; a click on the card of the plan checked shows its list again from the first batch.
  const other = [...plans.entries()].filter(([name, count]) => name !== plan && count > 0).sort((a, b) => b[1] - a[1])[0] ?? null;
  let cards = { other: null, ok: true };
  if (other !== null) {
    await page.evaluate((name) => [...document.querySelectorAll('article')].find((node) => node.textContent.includes(name))?.click(), other[0]);
    await page.waitForTimeout(1200);
    const elsewhere = await page.evaluate(() => [...document.querySelectorAll('[data-testid="plan-req-rows"] li[data-testid="req-row"]')].map((row) => row.dataset.code));
    await page.evaluate((name) => [...document.querySelectorAll('article')].find((node) => node.textContent.includes(name))?.click(), plan);
    await page.waitForSelector('[data-testid="plan-req-rows"]', { timeout: 20000 });
    await page.waitForTimeout(1200);
    const back = await measure();
    cards = { other: other[0], requirementsThere: elsewhere.length, rowsBack: back.rows, sentinelBack: back.sentinel, ok: elsewhere.length > 0 && !elsewhere.includes(requirement) && back.sentinel === 1 && back.rows <= 110 };
  }
  // The page of an entry keeps its toolbar: the list of the entries that can be started now opens below its button.
  const pageRequirement = planRequirements.find((candidate) => candidate.code === requirement) ?? planRequirements[0];
  const entry = (pageRequirement.features[0] ?? pageRequirement.hotfixes[0])?.code ?? null;
  await page.goto(`${BOARD}requirements/${pageRequirement.code}/${entry}`);
  await page.waitForSelector('[data-testid="next-button"]', { timeout: 20000 });
  await page.waitForTimeout(800);
  await page.locator('[data-testid="next-button"]').click();
  await page.waitForTimeout(500);
  const next = await page.evaluate(() => document.querySelectorAll('[data-testid="next-menu"] li').length);
  await page.keyboard.press('Escape');
  await page.goto(`${BOARD}activity`);
  await page.waitForTimeout(2500);
  const activity = await page.evaluate(() => ({ view: document.querySelector('[data-testid="activity-view"]') !== null, rows: document.querySelectorAll('[data-testid="activity-view"] .session-list > li').length }));
  out.checks.A7 = { hint, copiedLines: lines.length, menuOpenAfterScroll: menu, exportMenu, cards, nextItems: next, activity, ok: /3/.test(hint ?? '') && lines.length === 4 && menu && exportMenu > 0 && cards.ok && next > 0 && activity.view };

  out.ok = Object.values(out.checks).every((check) => check.ok === true);
  return JSON.stringify(out, null, 1);
}
