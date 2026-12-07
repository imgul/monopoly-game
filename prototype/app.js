/* =====================================================================================
   PARCEL — prototype behaviour
   A tiny, dependency-free mock of the in-game screen. It is NOT the game engine: every
   rule here is hard-coded to demonstrate one design state from docs/07-ui-spec.md §4.1.
   ===================================================================================== */

const BOARD_URL = '../board/vantage-city.json';

/* ------------------------------------------------------------------ state */
const state = {
  board: null,
  spaces: [],
  groups: {},
  players: [
    { id: 'p1', name: 'Ada',  token: 'kite',      cash: 1240, pos: 17, sets: 2, held: false, bot: false, props: [] },
    { id: 'p2', name: 'Bo',   token: 'teapot',    cash: 860,  pos: 24, sets: 1, held: false, bot: false, props: [] },
    { id: 'p3', name: 'Cy',   token: 'compass',   cash: 415,  pos: 6,  sets: 0, held: true,  bot: false, props: [] },
    { id: 'p4', name: 'Dee',  token: 'paperclip', cash: 1930, pos: 33, sets: 1, held: false, bot: true,  props: [] },
  ],
  me: 'p1',
  round: 7,
  tiles: {},          // idx -> { owner, mortgaged, houses, hotel }
  log: [],
  phase: 'ROLL',      // ROLL | PURCHASE | AUCTION | POST_ROLL | DEBT | END_TURN | GAME_OVER
  sheet: null,
  deck: { fortune: 13, civic: 11 },
};

/* deterministic sample ownership so the board looks like turn 7 of a real game */
const SAMPLE_OWNERS = {
  1: 'p2', 3: 'p2', 6: 'p3', 8: 'p1', 9: 'p1', 11: 'p1', 13: 'p4', 14: 'p1',
  16: 'p4', 18: 'p4', 19: 'p2', 21: 'p3', 23: 'p3', 24: 'p1', 26: 'p4',
  27: 'p4', 29: 'p2', 31: 'p1', 32: 'p1', 34: 'p3', 37: 'p4', 39: 'p4',
  5: 'p2', 15: 'p1', 25: 'p3', 35: 'p4', 12: 'p1', 28: 'p2',
};
const SAMPLE_BUILDINGS = { 8: [2, 0], 9: [2, 0], 14: [1, 0], 3: [1, 0], 31: [3, 0], 32: [3, 0] };
const SAMPLE_MORTGAGED = new Set([6, 21, 26]);

/* ------------------------------------------------------------------ helpers */
const $ = (sel) => document.querySelector(sel);
const money = (n) => (n < 0 ? '−' : '') + '$' + Math.abs(n).toLocaleString('en-US');
const playerOf = (id) => state.players.find((p) => p.id === id);
const me = () => playerOf(state.me);
const ownerColor = (id) => ({ p1: 'var(--p1)', p2: 'var(--p2)', p3: 'var(--p3)', p4: 'var(--p4)' })[id] || 'var(--ink-faint)';
const ownerInitial = (id) => (playerOf(id)?.name?.[0] ?? '?');

const ICONS = {
  corner: { start: '▶', holding: '▣', park: '☕', summons: '⇥' },
  deck: { civic: '◈', fortune: '✦' },
  transit: '⇄',
  utility: '⚡',
  tax: '％',
};

/* grid placement: 0 at bottom-right, clockwise */
function cellFor(idx) {
  if (idx === 0) return { col: 11, row: 11, pos: 'corner' };
  if (idx < 10) return { col: 11 - idx, row: 11, pos: 'bottom' };
  if (idx === 10) return { col: 1, row: 11, pos: 'corner' };
  if (idx < 20) return { col: 1, row: 11 - (idx - 10), pos: 'left' };
  if (idx === 20) return { col: 1, row: 1, pos: 'corner' };
  if (idx < 30) return { col: 1 + (idx - 20), row: 1, pos: 'top' };
  if (idx === 30) return { col: 11, row: 1, pos: 'corner' };
  return { col: 11, row: 1 + (idx - 30), pos: 'right' };
}

/* ------------------------------------------------------------------ build board */
function buildBoard() {
  const board = $('#board');
  board.innerHTML = '';

  state.spaces.forEach((sp) => {
    const { col, row, pos } = cellFor(sp.idx);
    const tile = document.createElement('button');
    tile.type = 'button';
    tile.className = 'tile' + (sp.type === 'corner' ? ' corner' : '') + ' ' + sp.type;
    tile.dataset.pos = pos;
    tile.dataset.idx = String(sp.idx);
    tile.style.gridColumn = String(col);
    tile.style.gridRow = String(row);

    const t = state.tiles[sp.idx];
    const group = sp.group ? state.groups[sp.group] : null;
    if (group) tile.style.setProperty('--band', group.hex);
    if (t?.owner) {
      tile.classList.add('owned');
      tile.style.setProperty('--owner', ownerColor(t.owner));
    }
    if (t?.mortgaged) tile.classList.add('mortgaged');

    // group band (properties only) — absolutely positioned on the inner edge by CSS
    if (sp.type === 'property') {
      const band = document.createElement('div');
      band.className = 'band';
      tile.prepend(band);
    }

    // content varies by type
    if (sp.type === 'property') {
      tile.insertAdjacentHTML('beforeend',
        `<span class="name">${sp.name}</span><span class="price">$${sp.price}</span><span class="tagline">${group.tag}</span>`);
    } else if (sp.type === 'corner') {
      tile.insertAdjacentHTML('beforeend',
        `<span class="name">${sp.name}</span><span class="icon">${ICONS.corner[sp.corner]}</span><span class="sub">${sp.sub}</span>`);
    } else if (sp.type === 'deck') {
      tile.insertAdjacentHTML('beforeend',
        `<span class="name">${sp.name}</span><span class="icon">${ICONS.deck[sp.deck]}</span>`);
    } else if (sp.type === 'tax') {
      tile.insertAdjacentHTML('beforeend',
        `<span class="icon">${ICONS.tax}</span><span class="name">${sp.name}</span><span class="price">$${sp.amount}</span>`);
    } else {
      tile.insertAdjacentHTML('beforeend',
        `<span class="name">${sp.name}</span><span class="icon">${ICONS[sp.type]}</span><span class="price">$${sp.price}</span>`);
    }

    // owner chip
    if (t?.owner) {
      const chip = document.createElement('span');
      chip.className = 'ownerchip';
      chip.textContent = ownerInitial(t.owner);
      tile.appendChild(chip);
    }
    if (t?.mortgaged) {
      const m = document.createElement('span');
      m.className = 'mchip';
      m.textContent = 'M';
      tile.appendChild(m);
    }
    // buildings
    if (t && (t.houses || t.hotel)) {
      const h = document.createElement('span');
      h.className = 'houses';
      h.innerHTML = t.hotel ? '<i class="hotel"></i>' : '<i></i>'.repeat(t.houses);
      tile.appendChild(h);
    }
    // tokens
    const here = state.players.filter((p) => p.pos === sp.idx);
    if (here.length) {
      const wrap = document.createElement('span');
      wrap.className = 'tokens';
      here.slice(0, 3).forEach((p, i) => {
        const tok = document.createElement('span');
        tok.className = 'token' + (i === 0 && p.id === state.players[0].id ? ' active' : '');
        tok.style.setProperty('--pc', ownerColor(p.id));
        tok.textContent = p.name[0];
        tok.title = `${p.name}${p.held ? ' (in Holding)' : ''}`;
        wrap.appendChild(tok);
      });
      if (here.length > 3) {
        const more = document.createElement('span');
        more.className = 'token overflow';
        more.textContent = '+' + (here.length - 3);
        wrap.appendChild(more);
      }
      tile.appendChild(wrap);
    }

    tile.setAttribute('aria-label', ariaForTile(sp, t));
    tile.addEventListener('click', () => openDeed(sp.idx));
    board.appendChild(tile);
  });

  // centre panel
  const centre = document.createElement('div');
  centre.className = 'centre';
  centre.innerHTML = `
    <div class="ctitle">PAR<span>C</span>EL</div>
    <div class="cround">Round ${state.round}</div>
    <div class="decks">
      <div class="pile">FORTUNE<b>${state.deck.fortune} left</b></div>
      <div class="pile">CIVIC<b>${state.deck.civic} left</b></div>
    </div>
    <div class="legend">
      ${state.players.map((p) => `<span style="--pc:${ownerColor(p.id)}"><i></i>${p.name}${p.bot ? ' <em style="font-style:normal;color:var(--ink-faint)">BOT</em>' : ''}</span>`).join('')}
    </div>`;
  board.appendChild(centre);
}

function ariaForTile(sp, t) {
  const parts = [sp.name];
  if (sp.group) parts.push(state.groups[sp.group].name);
  if (sp.price) parts.push(`$${sp.price}`);
  if (t?.owner) parts.push(`owned by ${playerOf(t.owner).name}`);
  if (t?.mortgaged) parts.push('mortgaged');
  if (t?.hotel) parts.push('hotel');
  else if (t?.houses) parts.push(`${t.houses} house${t.houses > 1 ? 's' : ''}`);
  return parts.join(', ');
}

/* ------------------------------------------------------------------ players + dock */
function renderPlayers() {
  const wrap = $('#players');
  wrap.innerHTML = '';
  state.players.forEach((p) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'pchip' + (p.id === state.me ? ' you' : '');
    b.style.setProperty('--pc', ownerColor(p.id));
    if (p.id === state.me && state.phase !== 'END_TURN') b.classList.add('active');
    b.innerHTML = `
      <span class="dot" aria-hidden="true"></span>
      <span class="pcard">
        <span class="pname">${p.name}${p.bot ? '<span class="bot">BOT</span>' : ''}${p.id === state.me ? ' <span class="bot">YOU</span>' : ''}</span>
        <span class="psets">${p.held ? 'In Holding · ' : ''}${p.sets} complete set${p.sets === 1 ? '' : 's'}</span>
      </span>
      <span class="pcash">$${p.cash.toLocaleString('en-US')}</span>`;
    b.setAttribute('aria-label', `${p.name}, $${p.cash}, ${p.sets} complete sets${p.held ? ', in Holding' : ''}`);
    b.addEventListener('click', () => openPlayerSheet(p.id));
    wrap.appendChild(b);
  });
}

/* the dock is a pure render of the phase — docs/07 §4 */
function renderDock() {
  const ctx = $('#context');
  const body = $('#body');
  const actions = $('#actions');
  const sec = $('#secondary');
  body.innerHTML = '';
  actions.innerHTML = '';
  sec.innerHTML = '';

  const primary = (label, fn, opts = {}) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'primary' + (opts.danger ? ' danger' : '');
    b.textContent = label;
    if (opts.disabled) b.disabled = true;
    b.addEventListener('click', fn);
    actions.appendChild(b);
    return b;
  };
  const textbtn = (label, fn, cls = '') => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'textbtn ' + cls;
    b.textContent = label;
    b.addEventListener('click', fn);
    sec.appendChild(b);
  };

  switch (state.phase) {
    case 'ROLL':
      ctx.textContent = `Your turn · Round ${state.round}`;
      body.innerHTML = `<p class="hint">Tap Roll. You'll see the dice, then the board resolves one space at a time.</p>`;
      primary('Roll', () => {
        addLog('you', 'rolled', '<b>4 + 5 = 9</b>');
        state.phase = 'PURCHASE';
        render();
      });
      textbtn('Trade', openTradeSheet);
      break;

    case 'PURCHASE': {
      const sp = state.spaces[11]; // Spice Row — deterministic demo
      const p = me();
      const after = p.cash - sp.price;
      ctx.textContent = 'Land on Spice Row';
      body.innerHTML = deedHTML(sp) + `<div class="arith">
          <span><em>you have</em><b>$${p.cash}</b></span>
          <span class="${after < 0 ? 'bad' : 'ok'}"><em>after buying</em><b>$${after}</b></span>
          <span><em>rent with the set</em><b>$${sp.rent[0] * 2}</b></span>
        </div>`;
      primary(`Buy for $${sp.price}`, () => {
        const tile = { owner: state.me, mortgaged: false, houses: 0, hotel: false };
        state.tiles[11] = tile;
        me().cash = after;
        me().props.push(11);
        addLog('you', 'bought', `<b>Spice Row</b> for <span class="amt neg">−$${sp.price}</span>`);
        state.phase = 'POST_ROLL';
        render();
      });
      textbtn('Auction it', () => { state.phase = 'AUCTION'; state.bid = 10; render(); });
      break;
    }

    case 'AUCTION': {
      const sp = state.spaces[11];
      const lead = state.bid ?? 10;
      const next = lead + 5;
      ctx.textContent = `Auction · ${sp.name} · highest $${lead} (Bo)`;
      body.innerHTML = `<div class="stepper">
          <button type="button" id="bidminus" aria-label="Decrease bid">−</button>
          <input id="bidinput" inputmode="numeric" value="${next}" aria-label="Your bid" />
          <button type="button" id="bidplus" aria-label="Increase bid">+</button>
        </div>
        <p class="hint" style="margin-top:8px">You can bid up to $${me().cash}. Typing any whole dollar amount is allowed.</p>`;
      const input = $('#bidinput');
      $('#bidminus').onclick = () => { input.value = String(Math.max(1, Number(input.value) - 5)); };
      $('#bidplus').onclick = () => { input.value = String(Math.min(me().cash, Number(input.value) + 5)); };
      input.addEventListener('input', () => {
        const v = Number(input.value.replace(/[^0-9]/g, ''));
        if (v > me().cash) input.value = String(me().cash);
      });
      primary(`Bid $${next}`, () => {
        const v = Number(input.value) || next;
        addLog('you', 'bid', `<b>$${v}</b> at auction for Spice Row`);
        state.tiles[11] = { owner: state.me, mortgaged: false, houses: 0, hotel: false };
        me().cash -= v;
        addLog('you', 'won', `Spice Row for <span class="amt neg">−$${v}</span>`);
        state.phase = 'POST_ROLL';
        render();
      });
      textbtn('Pass', () => {
        addLog('you', 'passed', 'at the Spice Row auction');
        state.phase = 'POST_ROLL';
        render();
      });
      break;
    }

    case 'POST_ROLL':
      ctx.textContent = 'Your move · you may build, trade or mortgage, then end your turn';
      body.innerHTML = `<p class="hint">Build on a complete set from your portfolio, or trade for the parcel you need.</p>`;
      primary('End turn', () => {
        addLog('you', 'ended turn', '');
        state.phase = 'WAIT';
        render();
      });
      textbtn('Portfolio', openPortfolioSheet);
      textbtn('Trade', openTradeSheet);
      break;

    case 'DEBT':
      ctx.textContent = 'You owe Bo $120';
      body.innerHTML = `<div class="arith">
          <span><em>owed</em><b>$120</b></span>
          <span><em>cash</em><b>$${me().cash}</b></span>
          <span class="ok"><em>can raise</em><b>$310</b></span>
        </div>
        <p class="hint" style="margin-top:8px">Sell 2 houses on Kiln Row (+$50) and mortgage Ferrow St (+$30) to cover this.</p>`;
      primary('Pay $120', () => {
        me().cash -= 120;
        playerOf('p2').cash += 120;
        addLog('you', 'paid', 'a debt of <span class="amt neg">−$120</span> to <b>Bo</b>');
        state.phase = 'POST_ROLL';
        render();
      }, { disabled: me().cash < 120 });
      textbtn('Manage', openPortfolioSheet);
      textbtn('Declare bankruptcy', () => {
        addLog('you', 'declared', '<b>bankruptcy</b>');
        state.phase = 'GAME_OVER';
        render();
      }, 'danger');
      break;

    case 'WAIT':
      ctx.textContent = "Bo's turn · 0:38";
      body.innerHTML = `<p class="waiting"><b>Bo</b> is deciding whether to buy <b>Brine Walk</b>.</p>
        <ul class="tail">${state.log.slice(-4).reverse().map((r) => `<li>${plainRow(r)}</li>`).join('')}</ul>`;
      primary('End turn', () => { state.phase = 'ROLL'; render(); });
      textbtn('Trade', openTradeSheet);
      break;

    case 'GAME_OVER':
      ctx.textContent = 'Dee wins · Round 19';
      body.innerHTML = `<div class="arith">
          <span><em>Dee net worth</em><b>$3,180</b></span>
          <span><em>Ada</em><b>$2,410</b></span>
          <span><em>Bo</em><b>$1,120</b></span>
        </div>
        <p class="hint" style="margin-top:8px">Final standings are ordered by net worth, with the arithmetic shown on the standings sheet.</p>`;
      primary('Standings', openStandingsSheet);
      textbtn('Rematch', () => { location.reload(); });
      break;
  }

  // status line is the single source of "what is happening"
  $('#status').textContent = ctx.textContent;
}

/* ------------------------------------------------------------------ deed markup */
function deedHTML(sp) {
  const group = sp.group ? state.groups[sp.group] : null;
  const band = group ? `style="--band:${group.hex}"` : '';
  if (sp.type === 'property') {
    const rows = [
      ['Rent', `$${sp.rent[0]}`],
      ['With set', `$${sp.rent[0] * 2}`],
      ['1 house', `$${sp.rent[1]}`],
      ['2 houses', `$${sp.rent[2]}`],
      ['3 houses', `$${sp.rent[3]}`],
      ['4 houses', `$${sp.rent[4]}`],
      ['Hotel', `$${sp.hotelRent}`],
    ];
    return `<div class="deed" ${band}>
      <div class="dband"></div>
      <div class="dhead"><span class="dname">${sp.name}</span><span class="dprice">$${sp.price}</span></div>
      <table>${rows.map(([k, v]) => `<tr><td>${k}</td><td class="r">${v}</td></tr>`).join('')}
        <tr class="foot"><td>House / hotel</td><td class="r">$${sp.houseCost} each</td></tr>
        <tr class="foot"><td>Mortgage</td><td class="r">$${sp.mortgage}</td></tr>
      </table>
      <div class="dnote">${group.name} · build evenly across the set</div>
    </div>`;
  }
  if (sp.type === 'transit') {
    return `<div class="deed ${band}"><div class="dband" style="background:var(--ink-faint)"></div>
      <div class="dhead"><span class="dname">${sp.name}</span><span class="dprice">$${sp.price}</span></div>
      <table>
        <tr><td>1 line</td><td class="r">$25</td></tr><tr><td>2 lines</td><td class="r">$50</td></tr>
        <tr><td>3 lines</td><td class="r">$100</td></tr><tr><td>4 lines</td><td class="r">$200</td></tr>
        <tr class="foot"><td>Mortgage</td><td class="r">$${sp.mortgage}</td></tr>
      </table></div>`;
  }
  if (sp.type === 'utility') {
    return `<div class="deed ${band}"><div class="dband" style="background:var(--ink-faint)"></div>
      <div class="dhead"><span class="dname">${sp.name}</span><span class="dprice">$${sp.price}</span></div>
      <table><tr><td>One owned</td><td class="r">4 × dice</td></tr>
        <tr><td>Both owned</td><td class="r">10 × dice</td></tr>
        <tr class="foot"><td>Mortgage</td><td class="r">$${sp.mortgage}</td></tr></table></div>`;
  }
  if (sp.type === 'tax') {
    return `<div class="deed"><div class="dband" style="background:var(--neg)"></div>
      <div class="dhead"><span class="dname">${sp.name}</span><span class="dprice">$${sp.amount}</span></div>
      <div class="dnote">Pay the bank when you land here.</div></div>`;
  }
  if (sp.type === 'deck') {
    return `<div class="deed"><div class="dband" style="background:var(--accent)"></div>
      <div class="dhead"><span class="dname">${sp.name}</span><span class="dprice">${state.deck[sp.deck]} left</span></div>
      <div class="dnote">Draw the top card and resolve it immediately. Cards return to the bottom of the deck.</div></div>`;
  }
  return `<div class="deed"><div class="dband" style="background:var(--ink-faint)"></div>
    <div class="dhead"><span class="dname">${sp.name}</span><span class="dprice"></span></div>
    <div class="dnote">${sp.sub}</div></div>`;
}

/* ------------------------------------------------------------------ sheets */
function openSheet(title, html) {
  state.sheet = title;
  $('#sheettitle').textContent = title;
  $('#sheetbody').innerHTML = html;
  $('#sheet').hidden = false;
  $('#scrim').hidden = false;
  $('#btn-sheet-close').focus();
}
function closeSheet() {
  state.sheet = null;
  $('#sheet').hidden = true;
  $('#scrim').hidden = true;
}

function openDeed(idx) {
  const sp = state.spaces[idx];
  const t = state.tiles[idx];
  if (!sp) return;
  let extra = '';
  if (t?.owner) {
    extra = `<h3>Owner</h3><div class="kv">
      <dt>${playerOf(t.owner).name}</dt><dd>${ownerInitial(t.owner)}</dd>
      <dt>Status</dt><dd>${t.mortgaged ? 'Mortgaged' : 'Clear'}</dd>
      <dt>Buildings</dt><dd>${t.hotel ? 'Hotel' : t.houses ? t.houses + ' houses' : '—'}</dd>
    </div>`;
  } else if (sp.price) {
    extra = `<p>Unowned. Landing here opens a purchase decision; declining sends it to auction.</p>`;
  }
  openSheet(sp.name, deedHTML(sp) + extra);
}

function openPortfolioSheet() {
  const p = me();
  const rows = state.spaces
    .filter((sp) => state.tiles[sp.idx]?.owner === state.me)
    .map((sp) => {
      const t = state.tiles[sp.idx];
      return `<div class="minirow">
        <span class="sw" style="--band:${sp.group ? state.groups[sp.group].hex : 'var(--ink-faint)'}"></span>
        <span>${sp.name}${t.mortgaged ? ' <em style="font-style:normal;color:var(--ink-faint)">mortgaged</em>' : ''}</span>
        <span style="font-family:var(--mono)">${t.hotel ? 'H' : t.houses ? '▪'.repeat(t.houses) : '$' + sp.price}</span>
      </div>`;
    }).join('');
  openSheet(`${p.name}'s portfolio`, `
    <div class="kv"><dt>Cash</dt><dd>$${p.cash}</dd>
      <dt>Complete sets</dt><dd>${p.sets}</dd>
      <dt>Properties</dt><dd>${p.props.length || Object.values(state.tiles).filter((t) => t.owner === state.me).length}</dd></div>
    <h3>Parcels</h3>${rows || '<p>None yet.</p>'}`);
}

function openPlayerSheet(id) {
  const p = playerOf(id);
  const owned = state.spaces.filter((sp) => state.tiles[sp.idx]?.owner === id);
  openSheet(`${p.name}`, `
    <div class="kv">
      <dt>Cash</dt><dd>$${p.cash}</dd>
      <dt>Complete sets</dt><dd>${p.sets}</dd>
      <dt>Position</dt><dd>${state.spaces[p.pos].name}</dd>
      <dt>In Holding</dt><dd>${p.held ? 'Yes' : 'No'}</dd>
    </div>
    <h3>Parcels (${owned.length})</h3>
    <div class="chips">${owned.map((sp) => `<span class="pchipset" style="--band:${sp.group ? state.groups[sp.group].hex : 'var(--ink-faint)'}"><i></i>${sp.name}</span>`).join('') || '<p>None</p>'}</div>
    <p class="hint">Read-only. Inspection is always allowed, on anyone's turn.</p>`);
}

function openTradeSheet() {
  openSheet('Trade', `
    <div class="tradegrid">
      <div><h3>You give</h3>
        <div class="chips"><span class="pchipset" style="--band:#5B9BC4"><i></i>Loom Ln</span></div>
        <label class="hint" for="cashgive">Cash</label>
        <input id="cashgive" class="stepper" inputmode="numeric" value="0"
               style="height:40px;background:var(--bg);color:var(--ink);border:1px solid var(--line);border-radius:6px;text-align:center;font-family:var(--mono)" />
      </div>
      <div><h3>You get</h3>
        <div class="chips"><span class="pchipset" style="--band:#C4587A"><i></i>Guild Ave</span></div>
        <label class="hint" for="cashget">Cash</label>
        <input id="cashget" class="stepper" inputmode="numeric" value="80"
               style="height:40px;background:var(--bg);color:var(--ink);border:1px solid var(--line);border-radius:6px;text-align:center;font-family:var(--mono)" />
      </div>
    </div>
    <p class="hint">Buildings can never be traded — sell them to the bank first. Offers expire after 60 s.</p>
    <button class="primary" id="propose">Propose to Bo</button>`);
  $('#propose').onclick = () => {
    addLog('you', 'proposed', 'a trade to <b>Bo</b>');
    closeSheet();
  };
}

function openStandingsSheet() {
  const rows = [...state.players].sort((a, b) => b.cash - a.cash);
  openSheet('Final standings', `<div class="kv">${rows.map((p, i) => `
    <dt>${i + 1}. ${p.name}</dt><dd>$${p.cash.toLocaleString('en-US')}</dd>`).join('')}</div>
    <p class="hint">Net worth = cash + unmortgaged price + half price for mortgaged + buildings at cost.</p>`);
}

/* ------------------------------------------------------------------ log */
let logN = 0;
function addLog(who, verb, what) {
  const p = who === 'you' ? me() : playerOf(who);
  logN++;
  state.log.push({ n: logN, turn: state.round, who: p?.name ?? who, id: p?.id ?? state.me, verb, what });
  renderLog();
  const dot = document.querySelector('#btn-log .unread');
  const open = $('#logdrawer').dataset.open === 'true';
  if (dot) dot.hidden = open;
}
function plainRow(r) {
  return `<b>${r.who}</b> ${r.verb} ${r.what}`.replace(/<[^>]+>/g, '');
}
function renderLog() {
  const filter = document.querySelector('.filters .chip.on')?.dataset.filter ?? 'all';
  const list = $('#loglist');
  list.innerHTML = state.log
    .filter((r) => filter === 'all' || (filter === 'money' && /amt/.test(r.what)) || (filter === 'property' && /bought|won|parcel/i.test(r.verb + r.what)))
    .slice(-60)
    .map((r) => `<li class="logrow" data-pc="${ownerColor(r.id)}">
      <span class="t">${r.turn}</span><span class="who">${r.who}</span>
      <span class="what">${r.verb} ${r.what}</span></li>`)
    .join('');
  list.scrollTop = list.scrollHeight;
}

/* seeded demo log */
function seedLog() {
  const rows = [
    [6, 'Cy', 'p3', 'rolled', '3 + 3 = 6 (doubles)'],
    [6, 'Cy', 'p3', 'moved', 'to Brine Walk'],
    [6, 'Cy', 'p3', 'paid rent', '<span class="amt neg">−$6</span> to <b>Ada</b>'],
    [6, 'Cy', 'p3', 'rolled', '2 + 4 = 6'],
    [6, 'Cy', 'p3', 'moved', 'to Brine Walk'],
    [7, 'Ada', 'p1', 'rolled', '6 + 3 = 9'],
    [7, 'Ada', 'p1', 'moved', 'to Quay Pl'],
    [7, 'Ada', 'p1', 'drew', 'Fortune: Dividend day <span class="amt pos">+$50</span>'],
  ];
  rows.forEach(([turn, who, id, verb, what]) => {
    logN++;
    state.log.push({ n: logN, turn, who, id, verb, what });
  });
  renderLog();
}

/* ------------------------------------------------------------------ clutter overlay */
function renderClutter() {
  const on = !$('#clutter').hidden;
  if (!on) return;
  const zones = [
    { sel: '.topbar', label: 'top bar · 44px' },
    { sel: '.board', label: 'board' },
    { sel: '.dock', label: 'dock' },
    { sel: '.players', label: 'players strip' },
  ];
  const root = $('#clutter');
  root.innerHTML = '';
  zones.forEach(({ sel, label }) => {
    const el = document.querySelector(sel);
    if (!el) return;
    const r = el.getBoundingClientRect();
    const d = document.createElement('div');
    d.className = 'zone';
    d.style.cssText = `left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px`;
    d.innerHTML = `<span>${label}</span>`;
    root.appendChild(d);
  });
  const interactive = [...document.querySelectorAll('button, input, a')]
    .filter((el) => el.offsetParent !== null).length;
  const persistentButtons = [...document.querySelectorAll('#actions button, #secondary button, .topnav button')]
    .filter((el) => el.offsetParent !== null).length;
  const note = document.createElement('div');
  note.className = 'count';
  note.textContent = `zones 4 max · buttons ${persistentButtons} (budget ≤3) · interactive ${interactive}`;
  root.appendChild(note);
}

/* ------------------------------------------------------------------ wiring */
function render() {
  renderPlayers();
  renderDock();
  buildBoard();
  renderClutter();
}

function init(boardData) {
  state.board = boardData;
  state.spaces = boardData.spaces;
  state.groups = boardData.groups;

  // apply sample ownership
  for (const [idx, owner] of Object.entries(SAMPLE_OWNERS)) {
    const n = Number(idx);
    const [houses, hotel] = SAMPLE_BUILDINGS[n] ?? [0, 0];
    state.tiles[n] = { owner, mortgaged: SAMPLE_MORTGAGED.has(n), houses, hotel: !!hotel };
    playerOf(owner)?.props.push(n);
  }

  seedLog();
  render();

  $('#btn-log').addEventListener('click', () => {
    const dr = $('#logdrawer');
    const open = dr.dataset.open !== 'true';
    dr.dataset.open = String(open);
    dr.removeAttribute('hidden');
    $('#btn-log').setAttribute('aria-expanded', String(open));
    document.querySelector('#btn-log .unread').hidden = true;
    if (open) renderLog();
  });
  $('#btn-log-close').addEventListener('click', () => {
    $('#logdrawer').dataset.open = 'false';
    $('#btn-log').setAttribute('aria-expanded', 'false');
  });
  document.querySelectorAll('.filters .chip').forEach((c) => {
    c.addEventListener('click', () => {
      document.querySelectorAll('.filters .chip').forEach((x) => x.classList.remove('on'));
      c.classList.add('on');
      renderLog();
    });
  });
  $('#btn-sheet-close').addEventListener('click', closeSheet);

  // keyboard: Enter/Space open a deed (native button), Escape closes, arrows walk the track
  $('#board').addEventListener('keydown', (e) => {
    const cur = e.target.closest('.tile');
    if (!cur) return;
    const idx = Number(cur.dataset.idx);
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowUp: 10, ArrowDown: -10 }[e.key];
    if (step === undefined) return;
    e.preventDefault();
    const next = ((idx + step) % 40 + 40) % 40;
    $('#board').querySelector(`.tile[data-idx="${next}"]`)?.focus();
  });
  $('#scrim').addEventListener('click', closeSheet);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { closeSheet(); }
  });

  $('#btn-menu').addEventListener('click', () => {
    openSheet('Menu', `
      <h3>Room</h3><div class="kv"><dt>Code</dt><dd>7XQ4KM</dd><dt>Seats</dt><dd>4 of 6</dd></div>
      <h3>Rules</h3>
      <p>Baseline: current US Classic rules. Auctions on, 2025 mortgage handover, flat $200 levy.</p>
      <h3>Display</h3>
      <p><button class="chip" id="toggle-clutter">Toggle clutter budget overlay</button></p>
      <h3>About</h3>
      <p>PARCEL is an original game. Not affiliated with Hasbro or any publisher of “Monopoly”.</p>`);
    $('#toggle-clutter').onclick = () => {
      const c = $('#clutter');
      c.hidden = !c.hidden;
      renderClutter();
      closeSheet();
    };
  });

  const meta = $('#metaline');
  if (meta) meta.textContent = `${boardData.title} · ${state.spaces.length} spaces · board v${boardData.version}`;

  // expose a tiny hook for the screenshot/test harness
  window.__parcel = { state, render, setPhase: (p) => { state.phase = p; render(); } };
}

fetch(BOARD_URL)
  .then((r) => {
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.json();
  })
  .then(init)
  .catch((err) => {
    document.body.innerHTML =
      `<p style="padding:24px;font-family:system-ui">Could not load the board (${err.message}).
      Serve the repository root, then open <code>/prototype/</code> —
      e.g. <code>python3 -m http.server 4173</code>.</p>`;
  });
