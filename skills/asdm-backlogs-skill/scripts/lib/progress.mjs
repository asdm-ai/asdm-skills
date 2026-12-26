// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The progress summary of a Plan: the tables between the two markers, generated out of the frontmatter of the documents of the requirement (Plan decision 65) — two tables of six columns, one for the features with their tasks, one for the Hotfix entries.
import { compareCodes } from './codes.mjs';

/** The markers between which the progress summary of a Plan stands. */
export const PROGRESS_START = '<!-- backlogs:progress:start -->';
export const PROGRESS_END = '<!-- backlogs:progress:end -->';

// The progress summary of a Plan: the line ending after the first marker, the content between the markers and, when it ends with a line ending, that ending.
const BLOCK = /<!-- backlogs:progress:start -->(\r?\n)([\s\S]*?)(\r?\n)?<!-- backlogs:progress:end -->/;

// The six columns the summary generates, in their order.
const HEADINGS = { 'zh-CN': ['类型', '编号', '标题', '状态', '评审', '说明'], 'en-US': ['Type', 'Code', 'Title', 'Status', 'Review', 'Summary'] };

// The words of the rows and of the statuses, the reviews and the counts.
const TEXT = {
  'zh-CN': {
    rows: { feature: '特性', task: '任务', hotfix: 'Hotfix', deliverable: '交付物' },
    words: { todo: '待开始', doing: '进行中', done: '已完成', blocked: '阻塞', cancelled: '已取消' },
    hotfixWords: { todo: '待排查', doing: '修复中', done: '已落位', blocked: '阻塞', cancelled: '已取消' },
    reviews: { draft: '草稿', pending: '待评审', confirmed: '已确认' },
    symbols: { todo: '⬜', doing: '🔶', done: '✅', blocked: '⛔', cancelled: '⊘' },
    featureCount: (done, total) => `已完成任务 ${done}/${total}`,
    taskCount: (done, total) => `已完成步骤 ${done}/${total}`,
  },
  'en-US': {
    rows: { feature: 'Feature', task: 'Task', hotfix: 'Hotfix', deliverable: 'Deliverable' },
    words: { todo: 'Not started', doing: 'In progress', done: 'Done', blocked: 'Blocked', cancelled: 'Cancelled' },
    hotfixWords: { todo: 'To triage', doing: 'Being fixed', done: 'Landed', blocked: 'Blocked', cancelled: 'Cancelled' },
    reviews: { draft: 'Draft', pending: 'Pending review', confirmed: 'Confirmed' },
    symbols: { todo: '⬜', doing: '🔶', done: '✅', blocked: '⛔', cancelled: '⊘' },
    featureCount: (done, total) => `${done}/${total} tasks done`,
    taskCount: (done, total) => `${done}/${total} steps done`,
  },
};

const cell = (text) => String(text ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
const link = (text, path) => (path ? `[${cell(text)}](${encodeURI(path)})` : cell(text));

/** What the Plan already holds in its progress summary: the headings of the columns beyond the sixth, and per code the cells of these columns. A summary that is not a table gives nothing. */
export function existingProgress(text) {
  const block = BLOCK.exec(text);
  const extra = [];
  const carried = new Map();
  if (!block) return { extra, carried };
  const lines = block[2].split(/\r?\n/).filter((line) => line.trim() !== '');
  const cellsOf = (line) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((part) => part.trim());
  for (const line of lines) {
    const cells = cellsOf(line);
    if (cells.length <= 6) continue;
    const code = /\b(?:FT\d{2}[A-Z]?|TASK\d+[A-Z]?\.\d+[A-Z]?|HOTFIX\d+)\b/.exec(cells.slice(0, 2).join(' '))?.[0];
    if (!code) {
      if (!extra.length && cells.slice(6).some((heading) => heading !== '' && !/^[-: ]+$/.test(heading))) extra.push(...cells.slice(6));
      continue;
    }
    carried.set(code, cells.slice(6));
  }
  return { extra, carried };
}

/**
 * The tables of the progress summary of a requirement suite as the parser
 * reads it: two tables of six columns — the type, the code, the title, the
 * status, the review and the summary —, one for the features with their
 * tasks and their deliverables, one for the Hotfix entries with theirs. The
 * title of an entry links to its own document, the title of a deliverable to
 * its file; the status and the review come from the frontmatter; the summary
 * is the `summary` of the entry, or what was completed when it states none.
 * `carried` holds, by code, the cells of the columns beyond the sixth that
 * the Plan had already, and `extra` their headings.
 */
export function progressTables(suite, { lang = 'zh-CN', existing = { extra: [], carried: new Map() } } = {}) {
  const text = TEXT[lang] ?? TEXT['zh-CN'];
  const statusOf = (entry) => `${text.symbols[entry.status] ?? ''} ${(entry.kind === 'hotfix' ? text.hotfixWords : text.words)[entry.status] ?? entry.status ?? ''}`.trim();
  const reviewOf = (entry) => text.reviews[entry.data?.review] ?? '';
  const summaryOf = (entry, count) => entry.data?.summary ?? count;
  const row = (type, code, title, path, status, review, summary, codeKey = code) => {
    const more = existing.carried.get(codeKey) ?? [];
    return `| ${[text.rows[type], code, link(title, path), status, review, summary, ...more].map(cell).join(' | ')} |`;
  };
  const deliverables = (entry) => (Array.isArray(entry.data?.deliverables) ? entry.data.deliverables : []).map((item) => row('deliverable', '', basename(item?.file), item?.file, '', '', item?.summary, entry.code));
  const header = `| ${HEADINGS[lang].concat(existing.extra).join(' | ')} |`;
  const rule = `|${HEADINGS[lang].concat(existing.extra).map(() => '---').join('|')}|`;
  const main = [header, rule];
  for (const feature of suite.features) {
    const tasks = feature.tasks.length;
    main.push(row('feature', feature.code, feature.data?.title ?? feature.title, relative(feature.path, suite.path), statusOf(feature), reviewOf(feature), summaryOf(feature, text.featureCount(feature.tasks.filter((task) => task.status === 'done').length, tasks))));
    main.push(...deliverables(feature));
    for (const task of feature.tasks) {
      const steps = task.steps.length;
      main.push(row('task', task.code, task.data?.title ?? task.title, relative(task.path, suite.path), statusOf(task), reviewOf(task), summaryOf(task, text.taskCount(task.steps.filter((step) => step.status === 'done').length, steps))));
      main.push(...deliverables(task));
    }
  }
  const hotfix = [header, rule];
  for (const entry of [...suite.hotfixes].sort((a, b) => compareCodes(a.code, b.code))) {
    hotfix.push(row('hotfix', entry.code, entry.data?.title ?? entry.title, relative(entry.path, suite.path), statusOf(entry), reviewOf(entry), summaryOf(entry, text.taskCount(entry.steps.filter((step) => step.status === 'done').length, entry.steps.length))));
    hotfix.push(...deliverables(entry));
  }
  // The table of the Hotfix entries stands only when there is an entry to state.
  return { main, hotfix: suite.hotfixes.length > 0 ? hotfix : [] };
}

function basename(path) {
  return String(path).split('/').at(-1);
}

/** The path of a document of the suite as a link from its Plan states it: relative to the directory of the requirement. */
function relative(path, suitePath) {
  if (typeof path !== 'string') return null;
  return path.startsWith(`${suitePath}/`) ? path.slice(suitePath.length + 1) : path;
}

/** Whether a Plan holds the two markers of the progress summary. */
export function hasProgressMarkers(text) {
  return text.includes(PROGRESS_START) && text.includes(PROGRESS_END);
}

/**
 * The Plan with its progress summary written between the two markers from
 * the documents of its requirement; every other byte stays as it was.
 * `null` when the Plan has no markers.
 */
export function writeProgress(text, suite, { lang = 'zh-CN' } = {}) {
  if (!BLOCK.test(text)) return null;
  const existing = existingProgress(text);
  const tables = progressTables(suite, { lang, existing });
  const summary = [...tables.main, ...(tables.hotfix.length > 0 ? ['', ...tables.hotfix] : [])].join('\n');
  return text.replace(BLOCK, (_, eol) => `${PROGRESS_START}${eol}${summary}${eol}${PROGRESS_END}`);
}
