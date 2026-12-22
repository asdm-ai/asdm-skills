// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 asdm.ai
// The activity center of the board — its third view, beside the plan page and the view of a requirement. It shows the sessions the board starts for an agent in three groups: the ones that wait in the queue, the ones that run and the ones that ended on the day shown. What needs a person is a mark on a session and a number at the top of the page; the filters and the search narrow the list; a click on a row shows the whole record of that session at the right; the days that hold ended sessions are the history; the entries that are in progress from outside the board stand in a group of their own and are not counted. The page is not built: the service hands this file out as it lies, and `app.js` imports it and gives it what it uses — the state of the page, the maker of elements, the texts and the icons. Nothing here writes a status: the one write is the cancellation of a session or of a batch, which goes through the interface of the board; the answer to a proposal — to carry the ticked parts out, or to drop it — goes through the page as well. Nothing opens a dialog: a click that writes is answered with a message, and a form that is being filled in is never drawn over.

/** The groups of the activity center, in the order they are shown. */
export const GROUPS = ['queued', 'running', 'ended'];

/** How a session can end, in the order the filter of the status offers them. */
export const OUTCOMES = ['success', 'unnecessary', 'rejected', 'changed', 'failed', 'timeout', 'cancelled', 'interrupted'];

/** The groups of the actions, in their order. */
const ACTION_GROUPS = ['status', 'proposal', 'execution'];

/** What the filter of the status names: a group, or — for the sessions that ended — how they ended, as `ended:<outcome>`. */
const STATUS_FILTER = new RegExp(`^(all|queued|running|ended(?::(?:${OUTCOMES.join('|')}))?)$`);

/** A day in the timezone of this machine, written `YYYY-MM-DD` as the service writes it. */
export function dayText(ms) {
  const date = new Date(ms);
  const pad = (number) => String(number).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Whether a text is a day of the calendar, written `YYYY-MM-DD`. */
const isDay = (text) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const ms = new Date(`${text}T00:00:00`).getTime();
  return !Number.isNaN(ms) && dayText(ms) === text;
};

/**
 * The filters of the activity page as its address names them: the day of the
 * history (`date`), the group or the way of ending (`status`), the action,
 * the requirement, whether only what needs a person is shown (`attention`),
 * the search (`q`) and the session whose detail is open (`session`). What the
 * address does not name, or names wrongly, is at its default.
 */
export function readFilters(params) {
  const day = params.get('date');
  const status = params.get('status') ?? '';
  return {
    date: day !== null && isDay(day) ? day : null,
    status: STATUS_FILTER.test(status) ? status : 'all',
    action: params.get('action') || 'all',
    req: params.get('req') || 'all',
    attention: params.get('attention') === '1',
    search: params.get('q') ?? '',
    session: params.get('session') || null,
  };
}

/** The filters as the address of the page names them; a filter that is at its default is left out. */
export function filtersQuery(filters) {
  const params = new URLSearchParams();
  if (filters.date !== null) params.set('date', filters.date);
  if (filters.status !== 'all') params.set('status', filters.status);
  if (filters.action !== 'all') params.set('action', filters.action);
  if (filters.req !== 'all') params.set('req', filters.req);
  if (filters.attention) params.set('attention', '1');
  if (filters.search !== '') params.set('q', filters.search);
  if (filters.session !== null) params.set('session', filters.session);
  return params;
}

/**
 * The sessions that pass the filters: by group or — for the sessions that
 * ended — by how they ended, by action, by the requirement of their entry, by
 * what needs a person, and by the code or the title of their entry.
 * `lookup(itemId)` states the requirement and the entry of a session, or
 * `undefined`.
 */
export function visibleSessions(sessions, filters, lookup = () => undefined) {
  const needle = filters.search.trim().toLowerCase();
  return sessions.filter((session) => {
    if (filters.status !== 'all') {
      const outcome = filters.status.startsWith('ended:') ? filters.status.slice(6) : null;
      if (outcome === null ? session.status !== filters.status : session.status !== 'ended' || session.outcome !== outcome) return false;
    }
    if (filters.action !== 'all' && session.action !== filters.action) return false;
    const found = lookup(session.itemId);
    if (filters.req !== 'all' && found?.requirement?.code !== filters.req) return false;
    if (filters.attention && !session.attention) return false;
    return needle === '' || [session.code, found?.entry?.title].some((text) => (text ?? '').toLowerCase().includes(needle));
  });
}

/** What the page shows of the activity center before the service stated it: no session, nothing from outside the board, no day in the history. */
export function emptyData() {
  return { groups: { queued: [], running: [], ended: [] }, counts: { queued: 0, running: 0, ended: 0 }, attention: 0, concurrency: { evaluating: 0, confirming: 0, committing: 0, executing: 0 }, limits: { evaluate: 0, run: 0, queue: 0 }, date: dayText(Date.now()), days: [] };
}

/** The keys of the record of a session that the detail shows under a heading of their own; the rest of the record is shown as it is. */
const KNOWN = ['request', 'stages', 'conclusion', 'decision', 'failure', 'interrupted', 'verification', 'commands', 'diff', 'usage', 'outcome', 'claim', 'execution', 'completion', 'result', 'record'];

/**
 * Makes the activity center with what the page gives it. `state` is the state
 * of the page: it holds the sessions and the entries from outside the board
 * as the service stated them, the tree of the entries, the language, whether
 * the agent command line is there, and the filters under `activity`. `h`
 * makes an element, `t` a text, `svgIcon` and `ICONS` draw the pictures and
 * `levelIcon` names the picture of a level; `durationText` states a length of
 * time. `entryOf(itemId)` states the requirement and the entry a session is
 * about; `openEntry(itemId)` opens the page of that entry and
 * `openOutside(entry)` the page of an entry from outside the board;
 * `cancel(session)` cancels a session and `cancelBatch(batch)` a batch;
 * `force(session, reason)` carries a session that was refused through after
 * all with the reason a person states, `drop(session)` leaves it refused and
 * `completeUpstream(session)` has the entries it waits for completed first;
 * `confirmProposal(session, items)` has the server carry out the parts of a
 * proposal the person ticked — their numbers — and `dropProposal(session)`
 * drops the proposal;
 * `setFilters(patch, testid)` changes a filter, `search(text)` the search and
 * `select(id)` the session whose detail is open — `null` for none;
 * `redraw()` draws the part of the page that changes with the sessions again;
 * `updateTimers()` draws the time each running session took so far anew; and
 * `open()` goes to the activity page from another page of the board.
 */
export function createActivity({ state, h, t, svgIcon, ICONS, levelIcon, durationText, entryOf, openEntry, openOutside, cancel, cancelBatch, force, drop, completeUpstream, confirmProposal, dropProposal, setFilters, search, select, redraw, updateTimers, open }) {
  const data = () => state.sessions ?? emptyData();
  const filters = () => state.activity;
  const every = () => [...data().groups.queued, ...data().groups.running, ...data().groups.ended];
  /** The parts of a proposal a person ticked, by session: every part until they untick one; a session that ended is forgotten. */
  const chosen = new Map();

  /** A text of the page, or `fallback` when no language holds it — the key comes back then. */
  const word = (key, fallback) => (t(key) === key ? fallback : t(key));
  /** A time as the page states it: the day and the hour in the language of the page, with the seconds in the record of a session. */
  const timeText = (iso, seconds = false) => new Date(iso).toLocaleString(state.lang ?? undefined, { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', ...(seconds ? { second: '2-digit' } : {}) });
  /** How a session is shown: waiting in the queue, running, or — once it ended — by how it ended. */
  const stateOf = (session) => (session.status === 'ended' ? session.outcome : session.status);
  /** Whether a person may cancel a session: one that waits or runs and is not being written or verified — the service leaves a session that is being committed alone. */
  const cancellable = (session) => session.status !== 'ended' && session.stage !== 'committing' && session.stage !== 'verifying';
  /** Whether a person still has to choose what to do with a session: one that ended as refused and whose way out was not chosen yet. */
  const awaiting = (session) => session.status === 'ended' && session.outcome === 'rejected' && session.attention === true;
  /** Whether the entry of a session waits for entries that are not completed: the way out that deals with them first is offered then. */
  const waits = (session) => (entryOf(session.itemId)?.entry?.waiting ?? []).length > 0;
  /** The session whose reason for carrying it through is being written, and what was written; no session when `null`. */
  let reasonFor = null;
  let reasonText = '';
  /** A note that a place holds nothing yet. */
  const empty = (text) => h('p', { class: 'empty' }, svgIcon(ICONS.inbox), text);
  /** A value the page has no words for, shown as it is — as JSON — so that nothing of a record is lost. */
  const json = (value) => h('pre', { class: 'session-json' }, typeof value === 'string' ? value : JSON.stringify(value, null, 2));
  /** Whether a session is the one whose detail is open. */
  const isSelected = (session) => filters().session === session.id;

  /** The way to the page of an entry — its picture, its code and its title — as a row shows it; a click opens the page of the entry. */
  function entryLink({ code, title, itemId }) {
    const go = (event) => {
      event.stopPropagation();
      if (itemId === undefined) openOutside({ code, title });
      else openEntry(itemId);
    };
    return h('button', { type: 'button', class: 'session-entry-link', 'data-testid': 'session-entry', 'data-code': code, title: title ?? undefined, onclick: go }, svgIcon(ICONS[levelIcon(code)]), h('span', { class: 'session-entry-code' }, code), title ? h('span', { class: 'session-entry-title' }, title) : null);
  }

  /** The time a session took: the time since it began while it waits or runs — drawn again now and then —, or the time from its beginning to its end once it ended. */
  function elapsed(session) {
    if (session.status !== 'ended') return h('span', { class: 'with-icon is-working', 'data-testid': 'work-timer', 'data-started': session.startedAt });
    return h('span', { class: 'with-icon' }, svgIcon(ICONS.clock), t('tookTime', { time: durationText((new Date(session.endedAt) - new Date(session.startedAt)) / (60 * 60 * 1000)) }));
  }

  /** How many sessions that have not ended belong to a batch. */
  const openOfBatch = (batch) => every().filter((session) => session.batchId === batch && session.status !== 'ended').length;

  /**
   * The three ways out of a session that ended as refused, on its row: to
   * have the entries it waits for completed first — when it waits for any —,
   * to carry it through after all with a reason the person states, and to
   * drop it. The reason is written in a small form that opens under the
   * buttons and closes when the way is chosen; a form that is being filled
   * in is never drawn over.
   */
  function waysOut(session) {
    const stop = (event) => event.stopPropagation();
    const opened = reasonFor === session.id;
    return [
      h(
        'span',
        { class: 'session-ways' },
        waits(session) ? h('button', { type: 'button', class: 'link', 'data-testid': 'complete-upstream', 'data-session': session.id, onclick: (event) => { stop(event); completeUpstream?.(session); } }, t('completeUpstream')) : null,
        h('button', { type: 'button', class: 'link', 'data-testid': 'force-button', 'data-session': session.id, 'aria-expanded': String(opened), onclick: (event) => { stop(event); reasonFor = opened ? null : session.id; reasonText = ''; redraw?.(); } }, t('force')),
        h('button', { type: 'button', class: 'link', 'data-testid': 'drop-button', 'data-session': session.id, onclick: (event) => { stop(event); drop?.(session); } }, t('drop')),
      ),
      opened
        ? h(
            'label',
            { class: 'session-reason', onclick: stop },
            h('span', {}, t('forceReason')),
            h('input', { type: 'text', 'data-testid': 'force-reason', 'data-session': session.id, placeholder: t('forceReason'), 'aria-label': t('forceReason'), value: reasonText, oninput: (event) => {
              reasonText = event.target.value;
              // The way is confirmed once a reason is written: the button follows what was written.
              const confirm = event.target.parentElement?.querySelector?.('[data-testid=force-confirm]');
              if (confirm) confirm.disabled = reasonText.trim() === '';
            } }),
            h('button', { type: 'button', class: 'btn', 'data-testid': 'force-confirm', disabled: reasonText.trim() === '', onclick: () => { if (reasonText.trim() === '') return; reasonFor = null; force?.(session, reasonText.trim()); } }, t('forceConfirm')),
          )
        : null,
    ];
  }

  /**
   * One session as a row: how it stands, its action, its entry, when it began,
   * how long it took, where it is — the place in the queue, the stage, or
   * when and how it ended — and what a person can do with it. A click on the
   * row opens its detail; the way to the entry and the cancellation act on
   * their own. The sessions of one batch are cancelled together by the button
   * that names the batch. A session that ended as refused offers its ways
   * out until the person chose one.
   */
  function row(session, position) {
    const found = entryOf(session.itemId);
    const at = stateOf(session);
    // A session that ended takes no ticks any more.
    if (session.status === 'ended') chosen.delete(session.id);
    const stage = session.status === 'ended' ? t('endedAtText', { time: timeText(session.endedAt) }) : session.status === 'queued' ? t('queuePosition', { position }) : word(`stages.${session.stage}`, session.stage ?? '');
    // An agent that executes states the step it is at beside its stage.
    const step = session.status === 'running' && session.stage === 'executing' && session.detail?.execution?.step > 0 ? ` · ${t('executingStep', { step: session.detail.execution.step })}` : '';
    const choose = (event) => {
      event.stopPropagation();
      select(session.id);
    };
    return h(
      'li',
      { class: `session-row${isSelected(session) ? ' is-selected' : ''}${session.attention ? ' is-attention' : ''}`, 'data-testid': 'session-row', 'data-session': session.id, 'data-code': session.code, 'data-status': at, 'data-action': session.action, 'data-stage': session.stage ?? undefined, 'data-batch': session.batchId ?? undefined, onclick: choose },
      h(
        'button',
        { type: 'button', class: 'session-select', 'aria-pressed': isSelected(session) ? 'true' : 'false', onclick: choose },
        h('span', { class: `session-state state-${at}` }, word(`sessionStates.${at}`, at)),
        h('span', { class: 'session-action' }, word(`actions.${session.action}`, session.action)),
        entryLink({ code: session.code, title: found?.entry?.title ?? null, itemId: session.itemId }),
        h('span', { class: 'session-time' }, t('startedAt', { time: timeText(session.startedAt) })),
        h('span', { class: 'session-elapsed' }, elapsed(session)),
        h('span', { class: `session-stage${session.attention ? ' is-attention' : ''}` }, session.attention ? svgIcon(ICONS.warning) : null, `${stage}${step}`),
      ),
      session.batchId ? h('span', { class: 'session-batch' }, session.batchId) : null,
      cancellable(session) ? h('button', { type: 'button', class: 'link', 'data-testid': 'cancel-session', 'data-session': session.id, onclick: (event) => { event.stopPropagation(); cancel(session); } }, t('cancel')) : null,
      cancellable(session) && session.batchId && openOfBatch(session.batchId) > 1 ? h('button', { type: 'button', class: 'link', 'data-testid': 'cancel-batch', 'data-batch': session.batchId, onclick: (event) => { event.stopPropagation(); cancelBatch(session.batchId); } }, t('cancelBatch')) : null,
      ...(awaiting(session) ? waysOut(session) : []),
    );
  }

  /** One of the three groups: its name with how many sessions it holds, and its rows — or a note that it holds none. */
  function groupSection(name, sessions) {
    const icon = { queued: 'inbox', running: 'play', ended: 'check' }[name];
    return h(
      'section',
      { class: 'session-group', 'data-testid': 'session-group', 'data-group': name },
      h('h2', { class: 'session-group-title' }, svgIcon(ICONS[icon]), h('span', {}, t(`sessionGroups.${name}`)), ' ', h('span', { class: 'session-group-count', 'data-testid': 'group-count' }, String(sessions.length))),
      sessions.length === 0 ? empty(t('groupEmpty')) : h('ul', { class: 'session-list' }, sessions.map((session, index) => row(session, index + 1))),
    );
  }

  /** What happened to an entry last, as the page says it: the status it was given, or a work session that opened. */
  function lastEventText(event) {
    if (!event) return '';
    if (event.kind === 'status') return t('lastEvent.status', { status: word(`words.${event.toStatus}`, event.toStatus ?? '') });
    return word(`lastEvent.${event.kind}`, event.kind);
  }

  /** The entries that are in progress from outside the board: a group of their own, read only, by the session the work session names — the ones that name none come last. */
  function outsideSection() {
    const outside = state.outside ?? { groups: [], count: 0 };
    return h(
      'section',
      { class: 'outside-group', 'data-testid': 'outside-group' },
      h('h2', { class: 'session-group-title' }, svgIcon(ICONS.external), h('span', {}, t('outsideTitle')), ' ', h('span', { class: 'session-group-count' }, String(outside.count))),
      outside.groups.length === 0
        ? empty(t('outsideEmpty'))
        : outside.groups.map((group) =>
            h(
              'div',
              { class: 'outside-session', 'data-session': group.sessionId ?? undefined },
              h('h3', { class: 'outside-session-title' }, svgIcon(ICONS.code), group.sessionId === null ? t('noSessionId') : t('outsideSessionOf', { session: group.sessionId })),
              h(
                'ul',
                { class: 'outside-list' },
                group.entries.map((entry) =>
                  h(
                    'li',
                    { class: 'outside-row', 'data-testid': 'outside-row', 'data-code': entry.code },
                    entryLink({ code: entry.code, title: entry.title }),
                    h('span', { class: 'outside-meta' }, t('outsideStarted', { time: timeText(entry.startedAt) })),
                    h('span', { class: 'outside-meta' }, t('lastEventAt', { event: lastEventText(entry.lastEvent), time: entry.lastEvent ? timeText(entry.lastEvent.at) : '' })),
                    h('span', { class: 'outside-meta' }, t('sessionId'), ' ', h('span', { class: 'outside-session-id' }, entry.sessionId ?? t('noSessionId'))),
                  ),
                ),
              ),
            ),
          ),
    );
  }

  /** The three groups with the sessions that pass the filters, and the entries from outside the board. */
  function list() {
    const { groups } = data();
    const visible = new Set(visibleSessions(every(), filters(), entryOf).map((session) => session.id));
    return h('div', { class: 'activity-list', 'data-testid': 'activity-list' }, ...GROUPS.map((name) => groupSection(name, groups[name].filter((session) => visible.has(session.id)))), outsideSection());
  }

  /** A heading with what stands under it. */
  const section = (title, ...content) => h('section', { class: 'detail-section' }, h('h3', {}, title), ...content);

  /** Pairs of a name and its value — a text or a node — in the order given; a value that is missing is left out. */
  function pairs(list) {
    return h('dl', { class: 'detail-pairs' }, ...list.filter(([, value]) => value !== undefined && value !== null && value !== false && value !== '').map(([name, value]) => h('div', { class: 'detail-pair' }, h('dt', {}, name), h('dd', {}, Array.isArray(value) ? json(value) : typeof value === 'object' ? value : String(value)))));
  }

  /** The conclusion of an agent: what it concluded, why, what it suggests and what it proposed. */
  function conclusion(value) {
    if (value === null || typeof value !== 'object') return json(value);
    return [pairs([[t('conclusion'), word(`conclusions.${value.conclusion}`, value.conclusion ?? '')], [t('conclusionReason'), value.reason], [t('conclusionSuggestion'), value.suggestion]]), value.proposal !== undefined && value.proposal !== null ? [h('h4', { class: 'detail-subhead' }, t('conclusionProposal')), json(value.proposal)] : null];
  }

  /**
   * The difference before and after a commit as the detail shows it: what was
   * written, line by line — the line the command layer stated —, and what the
   * rule refused under a heading of its own, with what the rule stated. A
   * record of another shape is shown as it is.
   */
  function diffOf(diff) {
    if (diff === null || typeof diff !== 'object' || !Array.isArray(diff.items)) return json(diff);
    const refused = Array.isArray(diff.refused) ? diff.refused : [];
    return [
      diff.items.length > 0 ? h('ul', { class: 'diff-list' }, diff.items.map((item) => h('li', { class: 'diff-item', 'data-testid': 'diff-item', 'data-code': item?.code }, typeof item?.line === 'string' ? item.line : json(item)))) : null,
      refused.length > 0 ? [h('h4', { class: 'detail-subhead', 'data-testid': 'diff-refused-title' }, t('diffRefused')), h('ul', { class: 'diff-list' }, refused.map((item) => h('li', { class: 'diff-item is-refused', 'data-testid': 'diff-refused', 'data-code': item?.code }, h('span', { class: 'code' }, item?.code ?? ''), ' ', item?.message ?? json(item))))] : null,
    ];
  }

  /**
   * The proposal of a session that waits for a person: every part with a box
   * to tick — a dependency an entry is to depend on another one, or a status
   * an entry is to take —, and the two ways to answer it. Every part is
   * ticked until the person unticks it; carrying the selected parts out asks
   * the page with their numbers, dropping asks the page to drop the session.
   * Nothing here writes: both go through the page.
   */
  function proposalForm(session, proposal) {
    let ticked = chosen.get(session.id);
    if (ticked === undefined) {
      ticked = new Set(proposal.map((_, index) => index));
      chosen.set(session.id, ticked);
    }
    const part = (item) => (typeof item?.dependsOn === 'string' ? t('proposalDepends', { code: item.code, other: item.dependsOn }) : t('proposalStatus', { code: item?.code, status: word(`words.${item?.status}`, item?.status ?? '') }));
    return [
      h('ul', { class: 'proposal-list' }, proposal.map((item, index) => h('li', { class: 'proposal-item', 'data-testid': 'proposal-item', 'data-code': item?.code, 'data-index': index }, h('label', { class: 'proposal-part' }, h('input', { type: 'checkbox', 'data-testid': 'proposal-check', 'data-index': index, checked: ticked.has(index), onchange: (event) => {
        if (event.target.checked) ticked.add(index);
        else ticked.delete(index);
        // The way to carry the parts out follows the boxes: it waits until at least one is ticked.
        const button = event.target.closest('[data-testid=proposal-actions]')?.querySelector('[data-testid=confirm-proposal]');
        if (button) button.disabled = ticked.size === 0;
      } }), h('span', {}, part(item)))))),
      h(
        'div',
        { class: 'proposal-actions', 'data-testid': 'proposal-actions' },
        h('button', { type: 'button', class: 'btn', 'data-testid': 'confirm-proposal', disabled: ticked.size === 0, onclick: () => confirmProposal?.(session, [...ticked].sort((one, other) => one - other)) }, t('confirmProposal')),
        h('button', { type: 'button', class: 'link', 'data-testid': 'drop-proposal', onclick: () => dropProposal?.(session) }, t('drop')),
      ),
    ];
  }

  /** How many lines of the output of a command the detail shows; a longer output is shown by its end. */
  const OUTPUT_LINES = 20;

  /** The output of a command as the detail shows it: whole when it is short, by its end when it is long — with a line that says so. */
  function outputText(text) {
    const lines = String(text).split('\n');
    return lines.length <= OUTPUT_LINES ? lines.join('\n') : `${t('outputTail', { total: lines.length, lines: OUTPUT_LINES })}\n${lines.slice(-OUTPUT_LINES).join('\n')}`;
  }

  /** A command that ran, with the end of its output and how it ended; a record of another shape is shown as it is. */
  function commandOf(command) {
    if (command === null || typeof command !== 'object') return h('li', {}, json(command));
    // A tool an agent that executes called: its name, what it was given, the end of what it produced — one row for each.
    if (typeof command.title === 'string' || typeof command.toolCallId === 'string') {
      return h('li', { class: 'session-command-row', 'data-testid': 'command-row', 'data-tool': typeof command.title === 'string' ? command.title : undefined }, h('code', { class: 'session-command' }, typeof command.title === 'string' ? command.title : json(command)), command.input !== undefined && command.input !== null ? h('pre', { class: 'session-json' }, typeof command.input === 'string' ? command.input : json(command.input)) : null, command.output ? h('pre', { class: 'session-json' }, outputText(command.output)) : null, command.permission ? h('p', { class: 'session-command-exit' }, t('commandPermission')) : null, command.exitCode !== undefined && command.exitCode !== null ? h('p', { class: 'session-command-exit' }, t('commandExit', { code: command.exitCode })) : null);
    }
    return h('li', {}, h('code', { class: 'session-command' }, String(command.command ?? json(command))), h('pre', { class: 'session-json' }, outputText(command.output)), command.exitCode !== undefined && command.exitCode !== null ? h('p', { class: 'session-command-exit' }, t('commandExit', { code: command.exitCode })) : null);
  }

  /**
   * The progress of an agent that executes: the step it is at — told as it
   * changes while the session runs — and how many turns it took so far, or
   * in all; a record of another shape is shown as it is.
   */
  function progressOf(execution, running) {
    if (execution === null || typeof execution !== 'object') return json(execution);
    return [
      h('p', { class: 'session-step', 'data-testid': 'executing-step' }, svgIcon(ICONS.play), t(running ? 'executingAt' : 'stepsTaken', { step: execution.step ?? 0 })),
      pairs([[t('turnsTaken'), t('turnsCount', { turns: execution.turns ?? 0 })], [t('agentPhase'), running && execution.phase ? word(`phases.${execution.phase}`, execution.phase) : null], [t('turnLimit'), execution.limited ? t('turnLimitReached') : null]]),
    ];
  }

  /**
   * What the work of an agent left in the workspace: the files that changed
   * — the documents with the lines they gained and lost —, what changed
   * outside the documents, the entries the documents gained, and what `check`
   * reports; a record of another shape is shown as it is.
   */
  function resultOf(result) {
    if (result === null || typeof result !== 'object' || !Array.isArray(result.changed)) return json(result);
    // A line that is blank — the empty lines a document gains between its paragraphs — is not worth a row.
    const lines = (texts, mark, tone) => (texts.length === 0 ? null : h('ul', { class: `diff-lines is-${tone}` }, texts.filter((text) => text.trim() !== '').map((text) => h('li', {}, `${mark} ${text}`))));
    const file = (entry) => h('li', { class: 'diff-item', 'data-testid': 'changed-file', 'data-document': entry?.document === true ? 'true' : 'false' }, h('code', {}, entry?.path ?? json(entry)), entry?.diff ? [lines(entry.diff.added ?? [], '+', 'added'), lines(entry.diff.removed ?? [], '−', 'removed')] : null);
    return [
      h('ul', { class: 'diff-list', 'data-testid': 'changed-files' }, result.changed.length === 0 ? h('li', { class: 'diff-item' }, t('noChanges')) : result.changed.map(file)),
      result.outside?.length > 0 ? [h('h4', { class: 'detail-subhead', 'data-testid': 'outside-title' }, t('outsideChanges')), h('ul', { class: 'diff-list', 'data-testid': 'outside-files' }, result.outside.map((path) => h('li', { class: 'diff-item is-refused' }, h('code', {}, String(path)))))] : null,
      result.entries?.length > 0 ? [h('h4', { class: 'detail-subhead', 'data-testid': 'added-title' }, t('addedEntries')), h('ul', { class: 'diff-list', 'data-testid': 'added-entries' }, result.entries.map((entry) => h('li', { class: 'diff-item', 'data-testid': 'added-entry', 'data-code': entry?.code }, h('span', { class: 'code' }, entry?.code ?? ''), ' ', entry?.title ?? '')))] : null,
      result.check?.lines?.length > 0 ? [h('h4', { class: 'detail-subhead', 'data-testid': 'check-title' }, t('checkReport')), h('pre', { class: 'session-json', 'data-testid': 'check-lines' }, result.check.lines.join('\n'))] : null,
    ];
  }

  /** The check of "complete" that follows the execution of an entry: who completed it — the agent by its own command, the board because every entry under it is completed, or the board after the agent assessed it —, what the agent concluded when nothing was written, and the verification of what was written; a record of another shape is shown as it is. */
  function completionOf(completion) {
    if (completion === null || typeof completion !== 'object') return json(completion);
    return [
      pairs([[t('completionBy'), word(`completion.${completion.by}`, completion.by ?? '')], [t('completionLine'), completion.line], [t('completionStatus'), completion.status ? word(`words.${completion.status}`, completion.status) : null], [t('completionRefused'), completion.refused]]),
      completion.conclusion !== undefined && completion.conclusion !== null ? conclusion(completion) : null,
      completion.text ? h('p', { class: 'session-text' }, completion.text) : null,
      completion.verification !== undefined ? json(completion.verification) : null,
    ];
  }

  /** The record of the conversation the command line kept: it stays for an execution, and where it lies is stated; a record of another shape is shown as it is. */
  function recordOf(record) {
    if (record === null || typeof record !== 'object') return json(record);
    return h('p', { class: 'session-note', 'data-testid': 'record-kept' }, record.file ? t('recordKept', { file: record.file }) : t('recordKeptNoFile', { id: record.agentSessionId ?? '' }));
  }

  /**
   * The usage of every turn of a session, one row for each: the tokens of
   * the turn — the input, with the part that came from the cache and the
   * part that did not; the output, with the part that was reasoning —, how
   * many model calls the turn made and with which model, how long the calls
   * took, and the credit the command line converted the turn to. A turn
   * whose calls were not all read is marked as incomplete; a conversation
   * whose usage could not be read states why.
   */
  function usageOf(usage) {
    if (usage === null || typeof usage !== 'object' || !Array.isArray(usage.turns)) return json(usage);
    const turn = (entry) =>
      h(
        'li',
        { class: `usage-turn${entry.complete === false ? ' is-incomplete' : ''}`, 'data-testid': 'usage-turn', 'data-turn': entry.turn, 'data-complete': entry.complete === false ? 'false' : 'true' },
        h('span', { class: 'usage-turn-number' }, t('usageTurn', { turn: entry.turn })),
        h('span', { class: 'usage-turn-tokens' }, t('usageInput', { input: entry.inputTokens, hit: entry.cacheHitTokens, miss: entry.cacheMissTokens }), ' · ', t('usageOutput', { output: entry.outputTokens, thinking: entry.thinkingTokens })),
        h('span', { class: 'usage-turn-meta' }, t('usageCalls', { calls: entry.calls }), typeof entry.model === 'string' && entry.model !== '' ? ` · ${entry.model}` : '', ' · ', t('usageTime', { time: entry.modelMs < 60 * 1000 ? t('unitSeconds', { seconds: Math.round(entry.modelMs / 1000) }) : durationText(entry.modelMs / (60 * 60 * 1000)) }), ' · ', entry.credit === null || entry.credit === undefined ? t('usageNoCredit') : t('usageCredit', { credit: entry.credit })),
        entry.complete === false ? h('span', { class: 'usage-turn-mark' }, t('usageIncomplete')) : null,
      );
    return [
      usage.turns.length === 0 ? h('p', { class: 'session-note', 'data-testid': 'usage-none' }, t('usageNoTurns')) : h('ol', { class: 'usage-turns', 'data-testid': 'usage-turns' }, usage.turns.map(turn)),
      usage.failure ? h('p', { class: 'session-note is-refused', 'data-testid': 'usage-failed' }, t('usageUnread', { reason: usage.failure })) : null,
    ];
  }

  /**
   * The record of one session as the page shows all of it: the request, the
   * time of each stage, the progress of an agent that executes, the
   * conclusion of the agent, the decision of the person, what was run and
   * what it changed, the completion that follows an execution, the
   * verification, the usage of each turn, a failure or an interruption, the
   * identifiers, and the end. What the record holds beyond these is shown as
   * it is.
   */
  function detailOf() {
    const id = filters().session;
    const session = id === null ? undefined : every().find((candidate) => candidate.id === id);
    if (!session) return null;
    const record = session.detail ?? {};
    const request = record.request ?? {};
    const found = entryOf(session.itemId);
    const at = stateOf(session);
    const rest = Object.fromEntries(Object.entries(record).filter(([key]) => !KNOWN.includes(key)));
    return h(
      'aside',
      { class: 'activity-detail', 'data-testid': 'session-detail', 'data-session': session.id },
      h(
        'div',
        { class: 'activity-detail-head' },
        h('h2', {}, h('span', { class: `session-state state-${at}` }, word(`sessionStates.${at}`, at)), h('span', { class: 'session-action' }, word(`actions.${session.action}`, session.action)), h('span', { class: 'code' }, session.code)),
        h('button', { type: 'button', class: 'icon-button', 'data-testid': 'close-detail', title: t('closeDetail'), 'aria-label': t('closeDetail'), onclick: () => select(null) }, svgIcon(ICONS.close)),
      ),
      section(
        t('detailRequest'),
        pairs([
          [t('requestAction'), `${word(`actions.${session.action}`, session.action)} · ${word(`actionGroups.${session.group}`, session.group ?? '')}`],
          [t('requestCode'), found?.entry?.title ? `${session.code} ${found.entry.title}` : session.code],
          [t('requestNote'), request.note],
          [t('requestReason'), request.reason],
          [t('batchId'), request.batch ?? session.batchId],
          [t('requestStartedAt'), timeText(session.startedAt, true)],
        ]),
      ),
      section(t('detailStages'), h('ol', { class: 'session-stages' }, (record.stages ?? []).map((stage) => h('li', {}, h('span', {}, word(`stages.${stage.stage}`, stage.stage ?? '')), h('time', { datetime: stage.at }, timeText(stage.at, true)))))),
      record.execution !== undefined ? section(t('detailProgress'), progressOf(record.execution, session.status === 'running' && session.stage === 'executing')) : null,
      record.claim !== undefined ? section(t('detailClaim'), pairs([[t('claimRefused'), record.claim?.refused === true ? t('affirmative') : null], [t('claimForced'), record.claim?.forced === true ? t('affirmative') : null]])) : null,
      record.conclusion !== undefined ? section(t('detailConclusion'), conclusion(record.conclusion)) : null,
      // A session that waits for a person about a proposal shows it to be ticked and answered.
      session.status === 'running' && session.stage === 'confirming' && Array.isArray(record.conclusion?.proposal) && record.conclusion.proposal.length > 0 ? section(t('proposalTitle'), proposalForm(session, record.conclusion.proposal)) : null,
      record.decision !== undefined ? section(t('detailDecision'), pairs([[t('decision'), word(`decisions.${record.decision.decision}`, record.decision?.decision ?? '')], [t('decisionItems'), record.decision?.items], [t('decisionReason'), record.decision?.reason]])) : null,
      record.commands !== undefined ? section(t('detailCommands'), Array.isArray(record.commands) ? h('ol', { class: 'session-commands' }, record.commands.map(commandOf)) : json(record.commands)) : null,
      record.diff !== undefined ? section(t('detailDiff'), diffOf(record.diff)) : null,
      record.verification !== undefined ? section(t('detailVerification'), json(record.verification)) : null,
      // The usage of the turns of the session, read from the record of the conversation; a session that made no call and whose record was read states nothing of it.
      session.usage !== undefined && (session.usage.turns?.length > 0 || session.usage.failure) ? section(t('detailUsage'), usageOf(session.usage)) : null,
      record.failure !== undefined ? section(t('detailFailure'), json(record.failure)) : null,
      record.interrupted !== undefined ? section(t('detailInterrupted'), json(record.interrupted)) : null,
      // An agent that executes: what it left, the check of "complete" that followed, the conversation record it keeps, and what it said.
      record.completion !== undefined ? section(t('detailCompletion'), completionOf(record.completion)) : null,
      record.result !== undefined ? section(t('detailResult'), resultOf(record.result)) : null,
      record.record !== undefined ? section(t('detailRecord'), recordOf(record.record)) : null,
      typeof record.execution?.text === 'string' && record.execution.text !== '' ? section(t('detailAgentText'), h('p', { class: 'session-text', 'data-testid': 'agent-text' }, record.execution.text)) : null,
      section(t('detailIds'), pairs([[t('sessionId'), session.id], [t('batchId'), session.batchId], [t('agentSessionId'), session.agentSessionId]])),
      session.status === 'ended' ? section(t('detailEnd'), pairs([[t('outcome'), word(`sessionStates.${session.outcome}`, session.outcome ?? '')], [t('endedAt'), timeText(session.endedAt, true)]])) : null,
      Object.keys(rest).length > 0 ? section(t('detailRest'), json(rest)) : null,
    );
  }

  /** The part of the page that changes with the filters and with the sessions: the groups with the entries from outside the board, and the detail of the session that is selected. */
  function body() {
    return [list(), detailOf()];
  }

  /** Whether a session is selected and shown in the detail. */
  const hasDetail = () => detailOf() !== null;

  /** A filter as a menu: its name, the options it offers — a pair of a value and its text, or a group of options that is made already — and the one that is chosen; a choice changes the filter `patch` names. */
  function selectOf(testid, label, options, value, change) {
    const option = (entry) => (Array.isArray(entry) ? h('option', { value: entry[0], selected: entry[0] === value }, entry[1]) : entry);
    return h('label', { class: 'activity-filter' }, h('span', { class: 'activity-filter-label' }, label), h('select', { 'data-testid': testid, 'aria-label': label, onchange: (event) => change(event.target.value) }, ...options.map(option)));
  }

  /** The actions of the sessions that are shown, in the order of their groups, each with the number of sessions that carry it. */
  const actionsPresent = () => {
    const seen = new Map();
    for (const session of every()) if (!seen.has(session.action)) seen.set(session.action, session.group ?? null);
    return [...seen].sort(([one, a], [other, b]) => ACTION_GROUPS.indexOf(a) - ACTION_GROUPS.indexOf(b) || one.localeCompare(other)).map(([action]) => action);
  };

  /** The requirements of the sessions that are shown, with their titles. */
  const requirementsPresent = () => {
    const seen = new Map();
    for (const session of every()) {
      const found = entryOf(session.itemId);
      if (found && !seen.has(found.requirement.code)) seen.set(found.requirement.code, found.requirement.title ?? '');
    }
    return [...seen];
  };

  /** The filters and the search: what needs a person, the status, the action, the requirement and the day of the history as menus, and the search by code or title. */
  function toolbar() {
    const { days } = data();
    const current = filters();
    const today = dayText(Date.now());
    const yesterday = dayText(Date.now() - 24 * 60 * 60 * 1000);
    const actions = actionsPresent();
    const requirements = requirementsPresent();
    // The days of the history: today — which is the day the service states when the address names none —, yesterday, and every day that holds sessions that ended; a day the address names that is none of these stays among the options, so that the menu shows what is chosen.
    const earlier = [...new Set(days)].filter((day) => day !== today && day !== yesterday);
    if (current.date !== null && current.date !== today && current.date !== yesterday && !earlier.includes(current.date)) earlier.unshift(current.date);
    const dayOption = (day) => [day === today ? '' : day, day === today ? t('dateToday') : day === yesterday ? t('dateYesterday') : day];
    // A filter the address names that the sessions no longer offer stays among the options, so that the menu shows what is chosen.
    const actionNames = ['all', ...(current.action !== 'all' && !actions.includes(current.action) ? [current.action] : []), ...actions];
    const requirementCodes = ['all', ...(current.req !== 'all' && !requirements.some(([code]) => code === current.req) ? [current.req] : []), ...requirements.map(([code]) => code)];
    const requirementTitle = (code) => code === 'all' ? t('filterAllRequirements') : requirements.find(([one]) => one === code)?.[1] ? `${code} ${requirements.find(([one]) => one === code)[1]}` : code;
    return h(
      'div',
      { class: 'req-toolbar activity-toolbar', 'data-testid': 'activity-toolbar' },
      h('label', { class: 'activity-check' }, h('input', { type: 'checkbox', 'data-testid': 'attention-filter', checked: current.attention, onchange: (event) => setFilters({ attention: event.target.checked }, 'attention-filter') }), t('attentionFilter')),
      selectOf(
        'session-status',
        t('filterStatus'),
        [
          ['all', t('filterAll')],
          ['queued', t('sessionGroups.queued')],
          ['running', t('sessionGroups.running')],
          // The sessions that ended, by how they ended.
          h('optgroup', { label: t('sessionGroups.ended') }, ...OUTCOMES.map((outcome) => h('option', { value: `ended:${outcome}`, selected: `ended:${outcome}` === current.status }, t(`sessionStates.${outcome}`)))),
        ],
        current.status,
        (value) => setFilters({ status: value }, 'session-status'),
      ),
      selectOf('session-action', t('filterAction'), actionNames.map((action) => [action, action === 'all' ? t('filterAllActions') : word(`actions.${action}`, action)]), current.action, (value) => setFilters({ action: value }, 'session-action')),
      selectOf('session-req', t('filterReq'), requirementCodes.map((code) => [code, requirementTitle(code)]), current.req, (value) => setFilters({ req: value }, 'session-req')),
      selectOf('session-date', t('filterDate'), [today, yesterday, ...earlier].map(dayOption), current.date === today ? '' : (current.date ?? ''), (value) => setFilters({ date: value === '' ? null : value }, 'session-date')),
      h('input', { type: 'search', class: 'activity-search', 'data-testid': 'session-search', placeholder: t('sessionSearch'), 'aria-label': t('sessionSearch'), value: current.search, oninput: (event) => search(event.target.value) }),
    );
  }

  /** The overview: how many sessions stand in each group, how many need a person, whether the agent command line is there, and how many sessions run at each stage under their limits. */
  function overview() {
    const { counts, attention, concurrency, limits } = data();
    const agent = state.agent;
    const agentState = agent === null || agent?.available === null || agent?.available === undefined ? 'checking' : agent.available === true ? 'available' : 'unavailable';
    const agentText = agentState === 'available' ? t('agentAvailable') : agentState === 'unavailable' ? t('agentUnavailable', { reason: agent.reason ?? '' }) : t('agentChecking');
    const icons = { queued: 'inbox', running: 'play', ended: 'check' };
    return h(
      'header',
      { class: 'detail-head workspace-head activity-head' },
      h('div', { class: 'detail-title' }, h('h1', {}, h('span', { class: 'with-icon' }, svgIcon(ICONS.activity), t('activityTitle'))), h('p', { class: 'workspace-note' }, t('activityNote'))),
      h('ul', { class: 'workspace-stats', 'data-testid': 'activity-stats' }, ...GROUPS.map((name) => h('li', { class: 'stat', 'data-testid': 'activity-stat', 'data-group': name }, h('span', { class: 'stat-value' }, String(counts[name])), h('span', { class: 'stat-label' }, svgIcon(ICONS[icons[name]]), t(`sessionGroups.${name}`))))),
      h('p', { class: `activity-attention${attention > 0 ? '' : ' is-clear'}`, 'data-testid': 'attention' }, svgIcon(ICONS.warning), t('attentionCount'), ' ', h('strong', { 'data-testid': 'attention-count' }, String(attention))),
      h('p', { class: 'activity-agent', 'data-testid': 'agent-state', 'data-state': agentState, title: agent?.version ?? undefined }, svgIcon(ICONS.code), agentText),
      h(
        'p',
        { class: 'activity-concurrency', 'data-testid': 'concurrency' },
        svgIcon(ICONS.clock),
        t('concurrency'),
        ' ',
        h('span', { 'data-testid': 'concurrency-evaluating' }, t('concurrencyEvaluating', { count: concurrency.evaluating, limit: limits.evaluate })),
        ' · ',
        h('span', { 'data-testid': 'concurrency-executing' }, t('concurrencyExecuting', { count: concurrency.executing, limit: limits.run })),
        ' · ',
        h('span', { 'data-testid': 'concurrency-committing' }, t('concurrencyCommitting', { count: concurrency.committing })),
      ),
    );
  }

  /** The activity page: the overview, the filters and the search, and below them the groups with the detail of the selected session at the right. */
  function view() {
    const [groups, detail] = body();
    return h('section', { class: 'detail activity', 'data-testid': 'activity-view' }, overview(), toolbar(), h('div', { class: `activity-body${detail ? ' has-detail' : ''}`, 'data-testid': 'activity-body' }, groups, detail));
  }

  /** What the way to the activity center states besides its name: the number of sessions that have not ended, and the mark of what needs a person. */
  const marks = ({ running, attention }) => [running > 0 ? h('span', { class: 'tab-count', 'data-testid': 'activity-count' }, String(running)) : null, attention > 0 ? h('span', { class: 'tab-mark', 'data-testid': 'activity-mark', title: t('activityAttention', { count: attention }) }) : null];

  /** The way to the activity center at the top of every page: the page that is open, or a button that goes there. */
  const link = ({ active, running, attention }) => {
    const attrs = { class: `tab${active ? ' is-active' : ''}`, 'data-testid': 'activity-link', 'data-running': String(running), 'data-attention': String(attention) };
    const content = [svgIcon(ICONS.activity), h('span', {}, t('activityView')), ...marks({ running, attention })];
    return active ? h('span', { ...attrs, 'aria-current': 'page' }, ...content) : h('button', { ...attrs, type: 'button', onclick: open }, ...content);
  };

  return { view, body, hasDetail, marks, link, updateTimers };
}
