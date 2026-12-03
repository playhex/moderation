import { state, api } from './api.js';
import { esc, relativeTime, formatDate, navigate, REASONS } from './utils.js';
import { updateNav, pageNav } from './nav.js';

export async function renderAction(params) {
  updateNav();
  pageNav();

  const playerPublicId = params.get('player');
  const fromMessageId = params.get('message');
  const gamePublicId = params.get('game');

  if (!playerPublicId) { navigate('messages'); return; }

  document.getElementById('app').innerHTML = `
    <div class="mb-3">
      <a href="#/messages" id="link-back">← Back</a>
    </div>
    <div id="action-body">
      <div class="text-center py-5"><div class="spinner-border text-secondary"></div></div>
    </div>`;

  // Back to previous page (messages, avatars, videos, puzzles...), or messages if opened directly
  document.getElementById('link-back').addEventListener('click', e => {
    if (history.length > 1) {
      e.preventDefault();
      history.back();
    }
  });

  try {
    const [player, pastActions, allMessages, playerIps, cheatFlag] = await Promise.all([
      api('GET', `/api/admin/moderation/players/${playerPublicId}`),
      api('GET', `/api/admin/moderation/players/${playerPublicId}/actions`),
      state.messages
        ? Promise.resolve(state.messages)
        : api('GET', '/api/admin/moderation/chat-messages').then(m => { state.messages = m; return m; }),
      api('GET', `/api/admin/moderation/players/${playerPublicId}/ips`),
      api('GET', `/api/cheat-flags?players=${playerPublicId}`).then(flags => flags[playerPublicId] ?? null),
    ]);

    const playerMessages = allMessages.filter(entry => entry.message.player?.publicId === playerPublicId);
    renderForm(player, pastActions, playerMessages, fromMessageId, playerIps, cheatFlag, gamePublicId);
  } catch (e) {
    document.getElementById('action-body').innerHTML =
      `<div class="alert alert-danger">${esc(e.message)}</div>`;
  }
}

function renderPastActions(actions) {
  if (!actions.length) {
    return '<p class="text-muted small mb-0">No past actions.</p>';
  }

  const now = new Date();

  return actions.map(a => {
    const chatActive = a.chatBlockedUntil && new Date(a.chatBlockedUntil) > now;
    const contentActive = a.anyContentBlockedUntil && new Date(a.anyContentBlockedUntil) > now;
    const ipBanActive = a.ipBannedUntil && new Date(a.ipBannedUntil) > now;
    const badges = [];
    if (a.chatBlockedUntil) {
      badges.push(chatActive
        ? `<span class="badge text-bg-danger">Chat blocked until ${formatDate(a.chatBlockedUntil)}</span>`
        : `<span class="badge text-bg-secondary">Chat blocked (expired ${formatDate(a.chatBlockedUntil)})</span>`);
    }
    if (a.anyContentBlockedUntil) {
      badges.push(contentActive
        ? `<span class="badge text-bg-danger">Any content blocked until ${formatDate(a.anyContentBlockedUntil)}</span>`
        : `<span class="badge text-bg-secondary">Any content blocked (expired ${formatDate(a.anyContentBlockedUntil)})</span>`);
    }
    if (a.ipBannedUntil) {
      badges.push(ipBanActive
        ? `<span class="badge" style="background-color:#6f42c1">IPs banned until ${formatDate(a.ipBannedUntil)}</span>`
        : `<span class="badge text-bg-secondary">IPs banned (expired ${formatDate(a.ipBannedUntil)})</span>`);
    }
    if (!badges.length) {
      badges.push(`<span class="badge text-bg-warning text-dark">Warning</span>`);
    }
    if (a.automatic) {
      badges.push(`<span class="badge text-bg-info">Auto</span>`);
    }
    const badge = badges.join(' ');
    const ack = a.acknowledgedAt
      ? `<span class="text-muted small">Acknowledged ${formatDate(a.acknowledgedAt)}</span>`
      : `<span class="text-warning small">Not yet acknowledged</span>`;

    return `<div class="border rounded p-2 mb-2 small">
      <div class="d-flex justify-content-between align-items-start gap-2 flex-wrap">
        <div>
          ${badge}
          ${a.reason ? `<span class="ms-1 text-muted">${esc(REASONS[a.reason] ?? a.reason)}</span>` : ''}
        </div>
        <span class="text-muted">${formatDate(a.createdAt)}</span>
      </div>
      ${a.reasonDetails ? `<div class="mt-1">${esc(a.reasonDetails)}</div>` : ''}
      ${a.relatedChatMessages?.length ? `
        <ul class="list-unstyled mt-2 mb-0 border-top pt-2">
          ${a.relatedChatMessages.map(m => {
            const gameLink = m.game
              ? `<a href="${esc(state.apiBase)}/games/${esc(m.game.publicId)}" target="_blank">${esc(m.game.publicId.slice(0, 8))}…</a>`
              : '';
            return `<li class="text-muted"><span class="me-1">${gameLink}</span>${esc(m.content)}</li>`;
          }).join('')}
        </ul>` : ''}
      <div class="mt-1">${ack}</div>
    </div>`;
  }).join('');
}

export function renderPlayerIps(playerIps) {
  if (!playerIps.length) {
    return '<p class="text-muted small mb-0">No IPs recorded.</p>';
  }

  return `<ul class="list-unstyled mb-0 small">
    ${playerIps.map(({ ip, lastUsedAt, otherPlayers }) => {
      const others = otherPlayers.length
        ? `<div class="ms-2 mt-1 text-warning">
            Also used by: ${otherPlayers.map(p =>
              `<a href="#/action?player=${esc(p.publicId)}">${esc(p.pseudo)}</a>`
            ).join(', ')}
          </div>`
        : '';
      return `<li class="mb-2">
        <code>${esc(ip)}</code>
        <span class="text-muted ms-1">— last used ${formatDate(lastUsedAt)}</span>
        ${others}
      </li>`;
    }).join('')}
  </ul>`;
}

function renderCheatFlag(cheatFlag) {
  if (!cheatFlag) {
    return '<p class="text-muted small mb-3">Not currently flagged as cheater.</p>';
  }

  return `<p class="mb-3"><span class="badge text-bg-danger">Flagged as cheater until ${formatDate(cheatFlag.endsAt)}</span>
    ${cheatFlag.restricted ? '<span class="badge text-bg-dark">restricted</span>' : '<span class="badge text-bg-secondary">not restricted</span>'}</p>`;
}

/**
 * Flag as cheater, optionally on a game. See CheatService.flagCheater() on server for all actions.
 */
function renderCheatCard(player, cheatFlag, gamePublicId) {
  return `<div class="card p-3 mt-4 border-danger">
    <h6 class="text-uppercase text-danger mb-3">Flag as cheater</h6>
    ${renderCheatFlag(cheatFlag)}
    <div id="cheat-result"></div>
    <div class="mb-3">
      <label class="form-label" for="input-cheat-game">Game <span class="text-muted small">(optional, public id: becomes friendly, King of the Hill result voided, message in game chat)</span></label>
      <input id="input-cheat-game" type="text" class="form-control font-monospace" value="${esc(gamePublicId ?? '')}" placeholder="Game public id">
    </div>
    <div class="mb-3">
      <label class="form-label" for="input-cheat-reason">Reason <span class="text-muted small">(sent to the cheater only)</span></label>
      <input id="input-cheat-reason" type="text" class="form-control" maxlength="255" placeholder="e.g. Used an AI during the game">
    </div>
    <div class="mb-3">
      <div class="form-check form-check-inline">
        <input class="form-check-input" type="radio" name="cheatType" id="radio-cheat-warn" value="warn">
        <label class="form-check-label" for="radio-cheat-warn">Flag only <span class="text-muted small">(displayed, player warned)</span></label>
      </div>
      <div class="form-check form-check-inline">
        <input class="form-check-input" type="radio" name="cheatType" id="radio-cheat-restrict" value="restrict" checked>
        <label class="form-check-label text-danger" for="radio-cheat-restrict">Flag and block <span class="text-muted small">(no ranked games, tournaments, King of the Hill)</span></label>
      </div>
    </div>
    <div class="mb-3">
      <label class="form-label" for="input-cheat-days">Duration</label>
      <div class="d-flex align-items-center gap-2 flex-wrap">
        <input id="input-cheat-days" type="number" class="form-control" min="1" max="365" value="182" style="max-width:100px">
        <span class="text-muted">days</span>
        ${[[3, '3 days'], [7, '1 week'], [30, '1 month'], [91, '3 months'], [182, '6 months'], [365, '1 year']].map(([days, label]) =>
          `<button type="button" class="btn btn-sm btn-outline-secondary btn-cheat-days" data-days="${days}">${label}</button>`
        ).join('')}
      </div>
      <div id="cheat-ends-at" class="form-text"></div>
    </div>
    <button id="btn-cheat-submit" class="btn btn-danger">Flag ${esc(player.pseudo)} as cheater</button>
  </div>`;
}

function bindCheatCard(player) {
  const daysInput = document.getElementById('input-cheat-days');
  const endsAt = document.getElementById('cheat-ends-at');
  const updateEndsAt = () => {
    const days = parseInt(daysInput.value, 10);
    endsAt.textContent = days > 0 ? `Until ${formatDate(new Date(Date.now() + days * 86400000))}` : '';
  };

  document.querySelectorAll('.btn-cheat-days').forEach(button => button.addEventListener('click', () => {
    daysInput.value = button.dataset.days;
    updateEndsAt();
  }));

  daysInput.addEventListener('input', updateEndsAt);
  updateEndsAt();

  document.getElementById('btn-cheat-submit').addEventListener('click', () => submitCheat(player));
}

async function submitCheat(player) {
  const gamePublicId = document.getElementById('input-cheat-game').value.trim();
  const reason = document.getElementById('input-cheat-reason').value.trim();
  const restricted = document.getElementById('radio-cheat-restrict').checked;
  const days = parseInt(document.getElementById('input-cheat-days').value, 10);
  const resultEl = document.getElementById('cheat-result');

  if (!reason) {
    resultEl.innerHTML = '<div class="alert alert-danger">Please write a reason.</div>';
    return;
  }

  if (!(days >= 1 && days <= 365)) {
    resultEl.innerHTML = '<div class="alert alert-danger">Duration must be between 1 and 365 days.</div>';
    return;
  }

  const summary = `Flag ${player.pseudo} as cheater for ${days} days${restricted ? ', and block' : ''}${gamePublicId ? ` on game ${gamePublicId.slice(0, 8)}` : ''}?`;

  if (!confirm(summary)) {
    return;
  }

  resultEl.innerHTML = '<div class="text-muted"><div class="spinner-border spinner-border-sm me-2"></div>Submitting…</div>';

  const path = gamePublicId
    ? `/api/admin/games/${encodeURIComponent(gamePublicId)}/players/${player.publicId}/cheat`
    : `/api/admin/players/${player.publicId}/cheat`;

  try {
    const playerCheat = await api('POST', path, { reason, restricted, days });

    resultEl.innerHTML = `<div class="alert alert-success">Flagged as cheater until ${formatDate(playerCheat.endsAt)}.</div>`;
  } catch (e) {
    resultEl.innerHTML = `<div class="alert alert-danger">Error: ${esc(e.message)}</div>`;
  }
}

function renderForm(player, pastActions, playerMessages, fromMessageId, playerIps, cheatFlag, gamePublicId) {
  const reasonOptions = '<option value="">— none —</option>'
    + Object.entries(REASONS).map(([value, label]) =>
        `<option value="${esc(value)}">${esc(label)}</option>`
      ).join('');

  const messageRows = playerMessages.map(entry => {
    const m = entry.message;
    const checked = m.publicId === fromMessageId ? 'checked' : '';
    const contentClass = m.deletedByModeration ? 'text-break text-decoration-line-through opacity-50' : 'text-break';
    let sourceCell;
    if (entry.source === 'game') {
      sourceCell = `<a href="${esc(state.apiBase)}/games/${esc(entry.data.publicId)}" target="_blank">${esc(entry.data.publicId.slice(0, 8))}…</a>`;
    } else {
      sourceCell = `#${esc(entry.data)}`;
    }
    return `<tr>
      <td class="text-center"><input class="form-check-input msg-checkbox" type="checkbox" value="${esc(m.publicId)}" ${checked}></td>
      <td>${sourceCell}</td>
      <td class="${contentClass}">${esc(m.content)}</td>
      <td class="text-muted small text-nowrap" title="${esc(m.createdAt)}">${relativeTime(m.createdAt)}</td>
    </tr>`;
  }).join('');

  document.getElementById('action-body').innerHTML = `
    <div class="row g-4">
      <div class="col-lg-4">
        <div class="card p-3 mb-4">
          <h6 class="text-uppercase text-muted mb-3">Player info</h6>
          <dl class="row mb-0">
            <dt class="col-5 text-muted small">Nickname</dt>
            <dd class="col-7">${esc(player.pseudo)}${player.isGuest ? ' <span class="badge text-bg-secondary">guest</span>' : ''}</dd>
            <dt class="col-5 text-muted small">First visit</dt>
            <dd class="col-7">${formatDate(player.createdAt)}</dd>
            <dt class="col-5 text-muted small">Registered</dt>
            <dd class="col-7">${player.registeredAt ? formatDate(player.registeredAt) : '<span class="text-muted">—</span>'}</dd>
          </dl>
        </div>
        <div class="card p-3 mb-4">
          <h6 class="text-uppercase text-muted mb-3">Past actions</h6>
          ${renderPastActions(pastActions)}
        </div>
        <div class="card p-3">
          <h6 class="text-uppercase text-muted mb-3">Known IPs</h6>
          ${renderPlayerIps(playerIps)}
        </div>
      </div>

      <div class="col-lg-8">
        <div class="card p-3 mb-4">
          <div class="d-flex align-items-center gap-2 mb-2">
            <h6 class="text-uppercase text-muted mb-0">Player messages</h6>
            <button id="btn-select-all" class="btn btn-sm btn-link text-muted p-0">all</button>
            <span class="text-muted">/</span>
            <button id="btn-select-none" class="btn btn-sm btn-link text-muted p-0">none</button>
          </div>
          ${playerMessages.length ? `
            <div class="table-responsive">
              <table class="table table-sm table-hover align-middle mb-0">
                <thead><tr><th style="width:1.5rem"></th><th>Game</th><th>Message</th><th>Date</th></tr></thead>
                <tbody>${messageRows}</tbody>
              </table>
            </div>` : '<p class="text-muted mb-0">No messages in current list.</p>'}
        </div>

        <div class="card p-3">
          <h6 class="text-uppercase text-muted mb-3">Moderation action</h6>
          <div id="action-result"></div>
          <div class="mb-3">
            <label class="form-label" for="input-reason">Reason</label>
            <select id="input-reason" class="form-select">${reasonOptions}</select>
          </div>
          <div class="mb-3">
            <label class="form-label" for="input-details">Details <span class="text-muted">(shown to player)</span></label>
            <textarea id="input-details" class="form-control" rows="2" placeholder="Optional free-form details…"></textarea>
          </div>
          <div class="mb-3">
            <div class="form-check form-check-inline">
              <input class="form-check-input" type="radio" name="actionType" id="radio-warn" value="warn" checked>
              <label class="form-check-label" for="radio-warn">Warning only</label>
            </div>
            <div class="form-check form-check-inline">
              <input class="form-check-input" type="radio" name="actionType" id="radio-block" value="block">
              <label class="form-check-label" for="radio-block">Block chat until…</label>
            </div>
            <div class="form-check form-check-inline">
              <input class="form-check-input" type="radio" name="actionType" id="radio-content-block" value="content-block">
              <label class="form-check-label" for="radio-content-block">Block any content until…</label>
            </div>
            <div class="form-check form-check-inline">
              <input class="form-check-input" type="radio" name="actionType" id="radio-ip-ban" value="ip-ban">
              <label class="form-check-label text-danger" for="radio-ip-ban">Ban IPs until…</label>
            </div>
          </div>
          <div id="date-picker-group" class="mb-3 d-none">
            <label class="form-label" for="input-block-until">Block chat until</label>
            <input id="input-block-until" type="date" class="form-control" style="max-width:280px">
          </div>
          <div id="content-date-picker-group" class="mb-3 d-none">
            <label class="form-label" for="input-content-block-until">
              Block any content until
              <span class="text-muted small">(cannot upload avatar, create or edit puzzles, videos, tournaments… Current avatar will be deleted)</span>
            </label>
            <input id="input-content-block-until" type="date" class="form-control" style="max-width:280px">
          </div>
          <div id="ip-ban-date-picker-group" class="mb-3 d-none">
            <label class="form-label" for="input-ip-ban-until">Ban all known IPs until <span class="text-muted small">(blocks connection from all known IPs)</span></label>
            <input id="input-ip-ban-until" type="date" class="form-control" style="max-width:280px">
          </div>
          <div class="mb-3">
            <div class="form-check">
              <input class="form-check-input" type="checkbox" id="check-moderate-nickname">
              <label class="form-check-label" for="check-moderate-nickname">Moderate nickname <span class="text-muted small">(rename to "moderated XXXX")</span></label>
            </div>
          </div>
          <button id="btn-submit" class="btn btn-warning">Submit moderation action</button>
        </div>
        ${renderCheatCard(player, cheatFlag, gamePublicId)}
      </div>
    </div>`;

  bindCheatCard(player);

  document.getElementById('btn-select-all')?.addEventListener('click', () =>
    document.querySelectorAll('.msg-checkbox').forEach(cb => cb.checked = true));

  document.getElementById('btn-select-none')?.addEventListener('click', () =>
    document.querySelectorAll('.msg-checkbox').forEach(cb => cb.checked = false));

  const hideDatePickers = () => {
    document.getElementById('date-picker-group').classList.add('d-none');
    document.getElementById('content-date-picker-group').classList.add('d-none');
    document.getElementById('ip-ban-date-picker-group').classList.add('d-none');
  };

  document.getElementById('radio-warn').addEventListener('change', hideDatePickers);

  document.getElementById('radio-block').addEventListener('change', () => {
    hideDatePickers();
    document.getElementById('date-picker-group').classList.remove('d-none');
  });

  document.getElementById('radio-content-block').addEventListener('change', () => {
    hideDatePickers();
    document.getElementById('content-date-picker-group').classList.remove('d-none');
  });

  document.getElementById('radio-ip-ban').addEventListener('change', () => {
    hideDatePickers();
    document.getElementById('ip-ban-date-picker-group').classList.remove('d-none');
  });

  document.getElementById('btn-submit').addEventListener('click', () => submitAction(player.publicId, player.pseudo));
}

async function submitAction(playerPublicId, playerPseudo) {
  const reason = document.getElementById('input-reason').value || null;
  const reasonDetails = document.getElementById('input-details').value.trim() || null;
  const isBlock = document.getElementById('radio-block').checked;
  const isContentBlock = document.getElementById('radio-content-block').checked;
  const isIpBan = document.getElementById('radio-ip-ban').checked;
  const blockUntilInput = document.getElementById('input-block-until')?.value;
  const contentBlockUntilInput = document.getElementById('input-content-block-until')?.value;
  const ipBanUntilInput = document.getElementById('input-ip-ban-until')?.value;
  const resultEl = document.getElementById('action-result');

  if (isBlock && !blockUntilInput) {
    resultEl.innerHTML = '<div class="alert alert-danger">Please pick a chat block-until date.</div>';
    return;
  }

  if (isContentBlock && !contentBlockUntilInput) {
    resultEl.innerHTML = '<div class="alert alert-danger">Please pick a content block-until date.</div>';
    return;
  }

  if (isIpBan && !ipBanUntilInput) {
    resultEl.innerHTML = '<div class="alert alert-danger">Please pick an IP ban-until date.</div>';
    return;
  }

  const relatedChatMessages = [...document.querySelectorAll('.msg-checkbox:checked')].map(cb => cb.value);
  const moderateNicknameChecked = document.getElementById('check-moderate-nickname')?.checked || false;

  resultEl.innerHTML = '<div class="text-muted"><div class="spinner-border spinner-border-sm me-2"></div>Submitting…</div>';

  try {
    await api('POST', '/api/admin/moderation/action', {
      playerPublicId,
      reason,
      reasonDetails,
      chatBlockedUntil: isBlock ? new Date(blockUntilInput).toISOString() : undefined,
      anyContentBlockedUntil: isContentBlock ? new Date(contentBlockUntilInput).toISOString() : undefined,
      ipBannedUntil: isIpBan ? new Date(ipBanUntilInput).toISOString() : undefined,
      relatedChatMessages,
      moderateNickname: moderateNicknameChecked ? playerPseudo : undefined,
    });

    resultEl.innerHTML = '<div class="alert alert-success">Action created successfully.</div>';
    state.messages = null;
  } catch (e) {
    resultEl.innerHTML = `<div class="alert alert-danger">Error: ${esc(e.message)}</div>`;
  }
}
