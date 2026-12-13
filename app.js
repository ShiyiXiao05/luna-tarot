'use strict';

const $ = id => document.getElementById(id);
const slots = $('slots');
const fan = $('fan');
const dialog = $('dialog');
const content = $('content');
const compact = matchMedia('(max-width: 640px)');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const numbers = ['I', 'II', 'III', 'IV', 'V'];
const prefix = 'luna-tarot.v1.';
const settings = { sound: false, reversals: true, history: true, ...load('settings', {}) };
let spread = SPREADS[0];
let deck = [];
let drawn = [];
let revealed = new Set();
let audio;
let toastTimer;

function load(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(prefix + key)) ?? fallback;
  } catch {
    return fallback;
  }
}

function save(key, value) {
  try {
    localStorage.setItem(prefix + key, JSON.stringify(value));
  } catch {
    toast('浏览器无法保存本机数据，本次仍可继续抽牌');
  }
}

function toast(text) {
  $('toast').textContent = text;
  $('toast').classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('visible'), 2600);
}

function chime(note = 523) {
  if (!settings.sound || !window.AudioContext) return;
  audio ??= new AudioContext();
  if (audio.state === 'suspended') audio.resume();
  const start = audio.currentTime;
  for (const harmonic of [1, 1.5, 2]) {
    const wave = audio.createOscillator();
    const gain = audio.createGain();
    wave.frequency.value = note * harmonic;
    const t = start + (harmonic - 1) * 0.09;
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(0.055 / harmonic, t + 0.018);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 1.15);
    wave.connect(gain).connect(audio.destination);
    wave.start(t);
    wave.stop(t + 1.2);
  }
}

function updateSound() {
  const action = settings.sound ? '关闭音效' : '开启音效';
  $('sound').title = action;
  $('sound').setAttribute('aria-label', action);
  $('sound').innerHTML = icon(settings.sound ? 'Volume2' : 'VolumeX');
}

function randomIndex(limit) {
  const buf = new Uint32Array(1);
  const cap = 2 ** 32 - (2 ** 32 % limit);
  do {
    crypto.getRandomValues(buf);
  } while (buf[0] >= cap);
  return buf[0] % limit;
}

function shuffle() {
  deck = TAROT.map((_, id) => ({ id, reversed: settings.reversals && randomIndex(2) === 1 }));
  for (let i = deck.length - 1; i > 0; i--) {
    const j = randomIndex(i + 1);
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  drawFan();
}

function start(next = spread) {
  spread = next;
  drawn = [];
  revealed.clear();
  $('title').textContent = spread.name;
  $('question').textContent = spread.question;
  $('reading').hidden = true;
  $('reading').replaceChildren();
  $('table').classList.remove('finished', 'ready');
  $('cards').hidden = false;
  fan.hidden = false;
  shuffle();
  render();
  window.scrollTo({top: 0, behavior: 'instant'});
}

// The visible fan samples a shuffled deck. Each selectable position holds a distinct card.
function drawFan() {
  const count = compact.matches ? 11 : 21;
  const items = [];
  for (let i = 0; i < count; i++) {
    const t = 2 * i / (count - 1) - 1;
    const button = document.createElement('button');
    button.className = 'fan-card';
    button.style.setProperty('--x', (t * 50) + '%');
    button.style.setProperty('--y', (t * t * 100) + '%');
    button.style.setProperty('--rot', (t * 23) + 'deg');
    button.style.setProperty('--delay', (i * 12) + 'ms');
    button.setAttribute('aria-label', '抽取第 ' + (i + 1) + ' 张牌');
    button.innerHTML = '<span class="back"></span>';
    button.onclick = () => pick(i, button);
    items.push(button);
  }
  fan.replaceChildren(...items);
}

function full() {
  return drawn.length === spread.positions.length;
}

function pick(index, button) {
  if (full() || button.disabled) return;
  $('toast').classList.remove('visible');
  const keyboard = button.matches(':focus-visible');
  const source = button.getBoundingClientRect();
  const slot = drawn.length;
  drawn.push(deck[index]);
  button.disabled = true;
  render();
  if (!reducedMotion.matches) {
    const target = slots.children[slot].querySelector('.back');
    const dest = target.getBoundingClientRect();
    const dx = source.x + source.width / 2 - dest.x - dest.width / 2;
    const dy = source.y + source.height / 2 - dest.y - dest.height / 2;
    target.animate([
      { transform: 'translate(' + dx + 'px,' + dy + 'px) rotate(' + button.style.getPropertyValue('--rot') + ') scale(.8)' },
      { transform: 'none' }
    ], { duration: 350, easing: 'cubic-bezier(.2,.65,.22,1)' });
  }
  chime([392, 440, 523, 587, 659][slot]);
  if (keyboard) (full() ? slots.querySelector('button') : fan.querySelector('button:enabled')).focus({preventScroll:true});
}

function drawRemaining() {
  $('toast').classList.remove('visible');
  const remaining = deck.filter(card => !drawn.includes(card));
  while (!full()) drawn.push(remaining.splice(randomIndex(remaining.length), 1)[0]);
  chime();
  render();
}

function undo() {
  if (!drawn.length || revealed.size) return;
  const card = drawn.pop();
  const button = fan.children[deck.indexOf(card)];
  if (button) button.disabled = false;
  render();
}

function reveal(index) {
  if (!full()) return;
  if (revealed.has(index)) return showCard(spread, drawn, index);
  const all = index === undefined;
  if (all) drawn.forEach((_, i) => revealed.add(i));
  else revealed.add(index);
  chime(659);
  if (revealed.size === drawn.length && settings.history) {
    const entry = { time: Date.now(), spread: spread.name, cards: drawn };
    save('history', [entry, ...readHistory()].slice(0, 50));
  }
  render();
  if (all) slots.querySelectorAll('.face').forEach(flip);
  else flip(slots.children[index].querySelector('.face'), 0);
}

function flip(face, index) {
  if (!reducedMotion.matches) {
    face.animate([{ transform: 'perspective(500px) rotateY(90deg)' }, { transform: 'none' }],
      { duration: 360, delay: index * 80, fill: 'backwards', easing: 'ease-out' });
  }
}

function orientation(card) {
  return card.reversed ? '逆位' : '正位';
}

function title(card) {
  return TAROT[card.id].name + ' · ' + orientation(card);
}

function face(card) {
  return `<span class="face"><img class="${card.reversed ? 'reverse' : ''}" src="cards/${card.id}.webp" alt="${title(card)}"></span>`;
}

function renderSlots() {
  const ready = full();
  slots.dataset.count = spread.positions.length;
  slots.innerHTML = spread.positions.map((label, i) => {
    const chosen = drawn[i];
    const open = revealed.has(i);
    const name = open ? title(chosen) : '翻开' + label;
    const picture = open ? face(chosen) : '<span class="back"></span>';
    const item = chosen
      ? `<button class="slot" aria-label="${name}" ${ready ? '' : 'disabled'}>${picture}</button>`
      : `<div class="slot empty" aria-hidden="true">${numbers[i]}</div>`;
    return `<div class="position">${item}<div class="label">${label}</div>
      ${open ? '<div class="caption">' + title(chosen) + '</div>' : ''}</div>`;
  }).join('');
  slots.querySelectorAll('button').forEach((button, i) => button.onclick = () => reveal(i));
}

function action(id, symbol, label, handler, primary = false) {
  const button = document.createElement('button');
  button.id = id;
  button.className = primary ? 'btn primary' : 'btn';
  button.innerHTML = icon(symbol) + label;
  button.onclick = handler;
  return button;
}

function render() {
  const ready = full();
  const done = ready && revealed.size === drawn.length;
  $('table').classList.toggle('ready', ready);
  $('table').classList.toggle('finished', done);
  renderSlots();
  $('progress').parentElement.hidden = done;
  $('cards').hidden = done;
  fan.hidden = ready;
  const actions = $('actions');
  actions.replaceChildren();
  if (done) {
    $('reading').hidden = false;
    $('reading').innerHTML = analysisRows(spread, drawn);
    const next = document.createElement('div');
    next.className = 'row-actions';
    next.append(action('change', 'LayoutGrid', '切换牌阵', openSpreads),
      action('again', 'RefreshCw', '再抽一次', () => start(), true));
    $('reading').append(next);
    return;
  }
  if (ready) {
    $('progress').textContent = revealed.size ? '已翻开 ' + revealed.size + ' / ' + drawn.length + ' 张' : '牌已抽齐，静心翻牌';
    if (!revealed.size) actions.append(action('undo', 'Undo2', '撤回', undo));
    actions.append(action('reveal', 'Sparkles', '全部翻开', () => reveal(), true));
    return;
  }
  $('progress').innerHTML = '凭直觉选取 ' + spread.positions.length + ' 张牌 <b>' + drawn.length + ' / ' + spread.positions.length + '</b>';
  if (drawn.length) {
    actions.append(action('undo', 'Undo2', '撤回', undo));
  } else {
    actions.append(action('shuffle', 'Shuffle', '洗牌', () => {
      shuffle();
      chime(329);
      toast('已重新洗牌');
    }));
  }
  actions.append(action('auto', 'Sparkles', drawn.length ? '随机补齐' : '一键抽牌', drawRemaining, true));
}

function analysisText(layout, card, i) {
  const field = card.reversed ? 'reversed' : 'upright';
  const idea = layout.love ? '<p>' + LOVE[card.id][field] + '</p>' : '';
  return `<small>${layout.positions[i]} · ${TAROT[card.id][field]}</small>
    <h3>${title(card)}</h3>${idea}<p class="prompt">${layout.prompts[i]}</p>`;
}

function analysisRows(layout, cards, images = false) {
  return cards.map((card, i) => `<article>${images ? face(card) : ''}
    <div>${analysisText(layout, card, i)}</div></article>`).join('');
}

function openSheet(label, markup, back) {
  $('dialog-title').textContent = label;
  $('back').hidden = !back;
  $('back').onclick = back || null;
  content.innerHTML = markup;
  if (!dialog.open) dialog.showModal();
  content.scrollTop = 0;
  $('close').focus({preventScroll:true});
}

function showCard(layout, cards, i) {
  const card = cards[i];
  openSheet(layout.positions[i], `<div class="detail">${face(card)}
    <div>${analysisText(layout, card, i)}</div></div>`);
}

function openSpreads() {
  const entries = SPREADS.map((item, i) => {
    const active = item === spread;
    const group = i === 0 ? icon('Heart') + '感情牌阵' : SPREADS[i-1].love && !item.love ? icon('Layers') + '通用牌阵' : '';
    return (group ? '<h3 class="group">' + group + '</h3>' : '') +
      `<button class="list-item" data-index="${i}" aria-pressed="${active}">
        <div><strong>${item.name}</strong> <small>${item.positions.length} 张</small>
        <p>${item.positions.join(' · ')}</p></div>${icon(active ? 'Check' : 'ChevronRight')}</button>`;
  });
  openSheet('切换牌阵', entries.join(''));
  content.querySelectorAll('[data-index]').forEach(button => {
    button.onclick = () => {
      const next = SPREADS[button.dataset.index];
      if (spread !== next) start(next);
      dialog.close();
    };
  });
}

function readHistory() {
  const records = load('history', []);
  if (!Array.isArray(records)) return [];
  return records.filter(item => {
    const layout = SPREADS.find(s => s.name === item?.spread);
    return layout && Number.isFinite(item.time) && Array.isArray(item.cards)
      && item.cards.length === layout.positions.length
      && item.cards.every(card => Number.isInteger(card?.id) && TAROT[card.id]);
  });
}

function openHistory() {
  const records = readHistory();
  if (!records.length) {
    openSheet('抽牌记录', '<p class="nothing">还没有记录</p>');
    return;
  }
  const rows = records.map((item, i) => {
    const date = new Date(item.time).toLocaleString('zh-CN', {dateStyle:'medium', timeStyle:'short'});
    return `<button class="list-item"><div><strong>${item.spread}</strong> <small>${date}</small>
      <p>${item.cards.map(c => TAROT[c.id].name + (c.reversed ? ' ↓' : ' ↑')).join('　')}</p></div>${icon('ChevronRight')}</button>`;
  });
  openSheet('抽牌记录', rows.join(''));
  content.querySelectorAll('button').forEach((button, i) => {
    button.onclick = () => {
      const item = records[i];
      const layout = SPREADS.find(s => s.name === item.spread);
      openSheet(layout.name, analysisRows(layout, item.cards, true), openHistory);
    };
  });
  content.append(action('clear', 'Trash2', '清空记录', () => {
    openSheet('清空本机抽牌记录？', '<div class="row-actions"></div>', openHistory);
    content.firstChild.append(action('cancel', 'ArrowLeft', '取消', openHistory),
      action('confirm', 'Trash2', '确认清空', () => {
        save('history', []);
        openHistory();
      }, true));
  }));
}

function openSettings() {
  const toggle = (key, label, detail) => `<label class="list-item">
      <div><strong>${label}</strong><p>${detail}</p></div>
      <input type="checkbox" role="switch" data-key="${key}" ${settings[key] ? 'checked' : ''}></label>`;
  openSheet('抽牌设置',
    toggle('reversals', '包含逆位', drawn.length ? '下次抽牌生效' : '关闭后仅抽取正位') +
    toggle('history', '保存抽牌记录', '仅保存在当前浏览器，最多 50 次') +
    '<p class="credit">经典韦特塔罗 · 78 张<br>插画 Pamela Colman Smith · <a target="_blank" rel="noopener noreferrer" href="https://commons.wikimedia.org/wiki/Category:Rider-Waite_tarot_deck">Wikimedia Commons</a></p>');
  content.querySelectorAll('input').forEach(input => {
    input.onchange = () => {
      settings[input.dataset.key] = input.checked;
      save('settings', settings);
      if (!drawn.length && input.dataset.key === 'reversals') shuffle();
    };
  });
}

$('sound').onclick = () => {
  settings.sound = !settings.sound;
  updateSound();
  save('settings', settings);
  chime();
};
$('switch').onclick = openSpreads;
$('history').onclick = openHistory;
$('prefs').onclick = openSettings;
$('close').onclick = () => dialog.close();
dialog.onclick = e => { if (e.target === dialog) dialog.close(); };
compact.addEventListener('change', () => {
  drawFan();
  for (const card of drawn) {
    const button = fan.children[deck.indexOf(card)];
    if (button) button.disabled = true;
  }
});
updateSound();
start();
