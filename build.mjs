/**
 * ═══════════════════════════════════════════════════════════════════
 *  СБОРЩИК САЙТА ERCYON
 *  Читает content/*.md  →  собирает готовый сайт в dist/
 *
 *  Запуск:  node build.mjs          (собрать)
 *           node build.mjs --serve  (собрать и открыть локально)
 *
 *  Зависимостей нет: обе библиотеки лежат в vendor/ и никуда не ходят.
 * ═══════════════════════════════════════════════════════════════════
 */
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { Marked } from './vendor/marked.esm.js';
import yaml from './vendor/js-yaml.mjs';
import { renderPage } from './templates/layout.mjs';
import * as views from './templates/views.mjs';
import { iconsPage } from './templates/icons-page.mjs';
import { COUNTRY_SECTIONS, INDUSTRIAL_COMMANDER_LEVELS, INDUSTRIAL_COMMANDER_POINTS, INDUSTRIAL_UNIT_TYPES, UNIT_TYPES } from './lib/country-data.mjs';
import { plainText, documentSearchText } from './lib/search-data.mjs';
import { libraryPage } from './templates/companion.mjs';
import { repairPageLinks } from './lib/page-links.mjs';

const ROOT = path.dirname(url.fileURLToPath(import.meta.url));
const ERA = process.env.ERCYON_ERA === 'xx' ? 'xx' : '';
const CONTENT = path.join(ROOT, 'content', ERA);
const STATIC = path.join(ROOT, 'static');
const DIST = path.join(ROOT, 'dist', ERA);
// База для GitHub Pages: сайт живёт в подпапке /Ercyon-site/.
// Задаётся переменной BASE_PATH при сборке (workflow). Локально пусто → корень.
export const BASE = (process.env.BASE_PATH || '').replace(/\/+$/, '') + (ERA ? `/${ERA}` : '');
const hasIndustrialEdition = fs.existsSync(path.join(ROOT, 'content', 'xx', 'settings.yml'));

const log = (...a) => console.log(...a);

/* ═════════════════════════ утилиты ═════════════════════════ */

const TRANSLIT = {
  а:'a',б:'b',в:'v',г:'g',д:'d',е:'e',ё:'e',ж:'zh',з:'z',и:'i',й:'y',к:'k',л:'l',м:'m',
  н:'n',о:'o',п:'p',р:'r',с:'s',т:'t',у:'u',ф:'f',х:'h',ц:'c',ч:'ch',ш:'sh',щ:'sch',
  ъ:'',ы:'y',ь:'',э:'e',ю:'yu',я:'ya'
};

export function slugify(s) {
  return String(s).toLowerCase().trim()
    .split('').map(ch => TRANSLIT[ch] ?? ch).join('')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 70) || 'razdel';
}

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c =>
    ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
}

const MONTHS = ['января','февраля','марта','апреля','мая','июня',
                'июля','августа','сентября','октября','ноября','декабря'];

export function humanDate(iso) {
  if (!iso) return '';
  const d = iso instanceof Date ? iso : new Date(iso);
  if (isNaN(d)) return String(iso);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

export function readingTime(text) {
  const words = (text || '').replace(/<[^>]+>/g, ' ').replace(/[^\wа-яёА-ЯЁ0-9]+/g, ' ').trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.ceil(words / 180));
}

/** Дата последней правки файла: сначала из git, иначе из шапки, иначе дата сборки. */
const BUILD_TIME = new Date();

/* Хостинги качают репозиторий «обрезанным», и тогда история правок недоступна.
   Один раз пробуем дотянуть её — чтобы даты обновления были настоящими. */
(function unshallow() {
  try {
    const shallow = execFileSync('git', ['rev-parse', '--is-shallow-repository'],
      { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    if (shallow === 'true') {
      execFileSync('git', ['fetch', '--unshallow', '--quiet'],
        { cwd: ROOT, stdio: 'ignore', timeout: 45000 });
    }
  } catch { /* нет git или нет сети — обойдёмся датой файла */ }
})();
function fileUpdated(abs, front) {
  if (front?.updated) return new Date(front.updated);
  try {
    const out = execFileSync('git', ['log', '-1', '--format=%cI', '--', abs],
      { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    if (out) return new Date(out);
  } catch { /* git недоступен — не страшно */ }
  try { return fs.statSync(abs).mtime; } catch { return BUILD_TIME; }
}

/* ═════════════════════════ подписи интерфейса ═════════════════════════ */

/** Достаёт надпись из настроек по пути вида 'news.empty'.
    Пустое или отсутствующее значение — берём запасное, чтобы сайт не «поплыл». */
export function makeL(S) {
  const root = S?.labels || {};
  return (dotted, fallback) => {
    const v = String(dotted).split('.').reduce((o, k) => (o == null ? o : o[k]), root);
    return v == null || v === '' ? fallback : v;
  };
}

/* Пока настройки не прочитаны, возвращаем запасные значения. */
let L = (_p, fb) => fb;

/* ═════════════════════════ markdown ═════════════════════════ */

const marked = new Marked({ gfm: true, breaks: false });

/** Разбирает YAML-шапку между --- */
function parseFront(raw, file) {
  const m = raw.match(/^﻿?---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!m) return { front: {}, body: raw };
  let front = {};
  try {
    front = yaml.load(m[1]) || {};
  } catch (e) {
    throw new Error(`Ошибка в YAML-шапке файла ${path.relative(ROOT, file)}:\n${e.message}`);
  }
  return { front, body: m[2] };
}

const CONTAINERS = {
  seal:  { cls: 'callout callout--seal',  icon: 'd-wax',   key: 'callouts.seal',  def: 'Важно'      },
  note:  { cls: 'callout callout--note',  icon: 'i-leaf',  key: 'callouts.note',  def: 'Заметка'    },
  warn:  { cls: 'callout callout--warn',  icon: 'i-seal',  key: 'callouts.warn',  def: 'Осторожно'  },
  quote: { cls: 'callout callout--quote', icon: 'i-quill', key: 'callouts.quote', def: 'Из хроники' },
};

/** Блоки вида  :::seal Заголовок … :::  превращаются в оформленные врезки. */
function renderMarkdown(md) {
  const lines = String(md).replace(/\r\n/g, '\n').split('\n');
  let html = '', buf = [], open = null;

  const flush = () => { if (buf.length) { html += marked.parse(buf.join('\n')); buf = []; } };

  for (const line of lines) {
    const o = line.match(/^:::[ \t]*([a-z]+)[ \t]*(.*)$/i);
    if (o && CONTAINERS[o[1].toLowerCase()] && !open) {
      flush();
      open = CONTAINERS[o[1].toLowerCase()];
      const title = (o[2] || '').trim() || L(open.key, open.def);
      html += `<aside class="${open.cls}"><div class="callout__head">`
            + `<svg class="callout__ico" aria-hidden="true"><use href="#${open.icon}"/></svg>`
            + `<span>${esc(title)}</span></div><div class="callout__body">`;
      continue;
    }
    if (/^:::[ \t]*$/.test(line) && open) { flush(); html += '</div></aside>'; open = null; continue; }
    buf.push(line);
  }
  flush();
  if (open) html += '</div></aside>';
  return html;
}

/** Доводка готового HTML: якоря, ленивые картинки, прокручиваемые таблицы, ❦. */
function polish(html, reservedIds = []) {
  const toc = [];
  const used = new Set(reservedIds);

  html = html.replace(/<h([23])>([\s\S]*?)<\/h\1>/g, (_, lvl, inner) => {
    const text = inner.replace(/<[^>]+>/g, '').trim();
    let id = slugify(text);
    let n = 2; while (used.has(id)) id = `${slugify(text)}-${n++}`;
    used.add(id);
    toc.push({ level: Number(lvl), text, id });
    return `<h${lvl} id="${id}">${inner}`
         + `<a class="anchor" href="#${id}" aria-label="Ссылка на раздел «${esc(text)}»">§</a></h${lvl}>`;
  });

  // внешние ссылки открываем в новой вкладке
  html = html.replace(/<a href="(https?:\/\/[^"]+)"/g,
    '<a href="$1" target="_blank" rel="noopener noreferrer" class="ext"');

  // картинки — с размерами и копиями для телефона, ленивые, с подписью из title
  html = html.replace(/<img\s[^>]*>/g, tag => {
    if (/\swidth=/.test(tag)) return tag;
    const extra = imgAttrs((tag.match(/\ssrc="([^"]*)"/) || [, ''])[1]);
    return extra ? tag.replace(/<img\s/, `<img${extra} `) : tag;
  });
  html = html.replace(/<p>(?:<a\s+([^>]+)>)?(<img [^>]+>)(?:<\/a>)?<\/p>/g, (_, aAttrs, img) => {
    const src = (img.match(/src="([^"]*)"/) || [, ''])[1];
    const alt = (img.match(/alt="([^"]*)"/) || [, ''])[1];
    const title = (img.match(/title="([^"]*)"/) || [, ''])[1];
    const cap = title || alt;
    const tag = img.replace('<img ', '<img loading="lazy" decoding="async" ');
    const wrapped = aAttrs
      ? `<a ${aAttrs}>${tag}</a>`
      : (src ? `<a class="fig__link" href="${src}" target="_blank" rel="noopener" title="Открыть в полном размере">${tag}</a>` : tag);
    return `<figure class="fig">${wrapped}${cap ? `<figcaption>${cap}</figcaption>` : ''}</figure>`;
  });
  html = html.replace(/<img (?![^>]*loading)/g, '<img loading="lazy" decoding="async" ');

  // таблицы прокручиваются на телефоне
  html = html.replace(/<table>/g, '<div class="table-wrap"><table>').replace(/<\/table>/g, '</table></div>');

  // одинокий ❦ — растительный разделитель
  html = html.replace(/<p>[\s]*❦[\s]*<\/p>/g,
    '<div class="rule" role="separator"><svg aria-hidden="true"><use href="#d-divider"/></svg></div>');

  // чекбоксы и код без сюрпризов
  html = html.replace(/<blockquote>/g, '<blockquote class="bq">');

  return { html, toc };
}

/* ═════════════════════════ чтение контента ═════════════════════════ */

function readDir(dir) {
  const p = path.join(CONTENT, dir);
  if (!fs.existsSync(p)) return [];
  return fs.readdirSync(p).filter(f => f.endsWith('.md')).sort()
    .map(f => {
      const abs = path.join(p, f);
      const raw = fs.readFileSync(abs, 'utf8');
      const { front, body } = parseFront(raw, abs);
      return { file: f, abs, front, body };
    });
}

function readYaml(name) {
  const abs = path.join(CONTENT, name);
  if (!fs.existsSync(abs)) return {};
  try {
    return yaml.load(fs.readFileSync(abs, 'utf8')) || {};
  } catch (e) {
    throw new Error(`Ошибка в файле content/${name}:\n    ${e.message}\n`
      + `    Подсказка: если в тексте есть двоеточие, возьмите значение в кавычки — `
      + `intro: "Карты: границы и земли".`);
  }
}

function loadSettings() {
  const s = readYaml('settings.yml');
  // Подписи интерфейса живут отдельным файлом: так две страницы панели
  // не затирают правки друг друга.
  s.labels = { ...(s.labels || {}), ...(readYaml('labels.yml').labels || {}) };
  s.categories = (s.categories || []).map((c, i) => ({ icon: 'i-leaf', order: i, ...c }));
  s.season = s.season || {};
  return s;
}

/* ═════════════════════ страховка разделов ═════════════════════
   Разделы, которые сайт знает «в лицо»: у них особая раскладка адресов
   («База» живёт в корне, страны и договоры — по /countries/…), поэтому,
   если такой раздел исчез из настроек, его страницы нельзя просто свалить
   в «Прочее» — поедут все адреса и старые ссылки перестанут открываться.
   Раздел, которого нет в настройках, считается скрытым: из меню и с главной
   он уходит (владелец удалил — значит удалил), но страницы остаются по своим
   прежним адресам, а сборка вслух перечисляет, что стало не видно. */
const CATEGORY_FALLBACKS = {
  base:      { title: 'База',             icon: 'seal',
               intro: 'С чего начать, как всё устроено и по каким правилам живёт мир.' },
  lore:      { title: 'Сеттинг',          icon: 'leaf',
               intro: 'История Эрциона, магия, народы и те, кто вершит судьбы.' },
  maps:      { title: 'Карты',            icon: 'map',
               intro: 'Как выглядит мир: границы, земли и то, что под ними.' },
  countries: { title: 'Страны',           icon: 'banner',
               intro: 'Досье держав, порядок вступления и реестр договоров.' },
  mechanics: { title: 'Механики',         icon: 'scales',
               intro: 'Правила экспансии, торговли, войн и исследований.' },
  news:      { title: 'Новости и пресса', icon: 'quill',
               intro: 'Что происходит в мире прямо сейчас и что пишут игроки.' },
  season:    { title: 'Сезон',            icon: 'crown',
               intro: 'Итоги, номинации и те, чьи имена остались в хронике.' },
  rules:     { title: 'Правила',          icon: 'scroll',
               intro: 'На чём держится игра и за что убирают из проекта.' },
};
const CATEGORY_ORDER = Object.keys(CATEGORY_FALLBACKS);

/** Разделы с материалами, убранные из меню, сохраняют свои адреса. */
function hiddenCategories(S, usedIds) {
  const order = id => CATEGORY_ORDER.includes(id) ? CATEGORY_ORDER.indexOf(id) : CATEGORY_ORDER.length;
  return [...usedIds]
    .filter(id => typeof id === 'string' && /^[a-z0-9-]+$/.test(id) && !S.categories.some(c => c.id === id))
    .sort((a, b) => order(a) - order(b) || a.localeCompare(b))
    .map(id => ({ id, order: order(id), hidden: true,
      ...(CATEGORY_FALLBACKS[id] || { title: id === 'archive' ? 'Архив' : id, icon: 'leaf', intro: '' }) }));
}

/* ═════════════════════════ сборка ═════════════════════════ */

function build() {
  const t0 = Date.now();
  const S = loadSettings();
  L = makeL(S);

  const pageFiles = readDir('pages').filter(x => !x.front.draft);
  const countryFiles = readDir('countries').filter(x => !x.front.draft);
  const treatyFiles = readDir('treaties').filter(x => !x.front.draft);
  const warFiles = readDir('wars').filter(x => !x.front.draft);
  const newsFiles = readDir('news').filter(x => !x.front.draft);

  /* Разделы, которых нет в настройках, разбираем до раскладки страниц:
     в меню их не будет, но адреса страниц должны остаться прежними. */
  const usedCats = new Set(pageFiles.map(x => x.front.category).filter(Boolean));
  if (countryFiles.length || treatyFiles.length) usedCats.add('countries');
  if (warFiles.length) usedCats.add('lore');
  if (newsFiles.length) usedCats.add('news');
  const hiddenCats = hiddenCategories(S, usedCats);

  /* Обложка сезона. Если файл не загрузился или его переименовали, на главную
     нельзя ставить битую картинку: панель нарисует узорную плашку, а сборка
     скажет, чего не хватает. */
  const lostCover = S.season.cover && imageMissing(S.season.cover) ? S.season.cover : null;
  if (lostCover) S.season.cover = '';

  const catById = Object.fromEntries([...S.categories, ...hiddenCats].map(c => [c.id, c]));
  const orphans = [];
  const docs = [];
  /* Разделы, чьё «лицо» уже занято страницей: второй такой странице адрес
     раздела не отдаём — иначе одна молча затрёт другую. */
  const catHomeTaken = new Set();

  const push = d => { docs.push(d); return d; };

  /* — обычные страницы — */
  for (const { file, abs, front, body } of pageFiles) {
    let cat = catById[front.category];
    if (!cat) {
      // Раздел удалили или переименовали. Страницу НЕ теряем: складываем
      // в раздел «Прочее», чтобы её можно было найти и перевесить в панели.
      if (!catById.other) {
        catById.other = { id: 'other', title: L('misc.orphan_category', 'Прочее'), icon: 'scroll',
                          intro: 'Страницы, чей раздел был удалён или переименован.' };
        S.categories.push(catById.other);
      }
      orphans.push(`${file} (категория «${front.category ?? '—'}»)`);
      cat = catById.other;
    }
    const slug = front.slug || slugify(front.title || path.basename(file, '.md'));
    /* Страница может быть лицом своего раздела: тогда она живёт прямо на его
       адресе (/rules/), а отдельный «обзор раздела» сборка не рисует. Для
       страниц, потерявших раздел, это не работает — они и так лежат в «Прочем». */
    const ownsCat = front.section_home === true && cat.id !== 'other' && !catHomeTaken.has(cat.id);
    if (front.section_home === true && !ownsCat && cat.id !== 'other') {
      log(`  ⚠ ${file}: раздел «${cat.title}» уже представлен другой страницей — `
        + `эта осталась на обычном адресе.`);
    }
    if (ownsCat) catHomeTaken.add(cat.id);
    const urlPath = ownsCat ? `/${cat.id}/`
      : cat.id === 'base' ? `/${slug}/`
      : `/${cat.id}/${slug}/`;
    const { html, toc } = polish(renderMarkdown(body));
    push({
      kind: 'page', title: front.title || slug, slug, url: urlPath, category: cat,
      order: Number(front.order ?? 100), summary: front.summary || '',
      html, toc, updated: fileUpdated(abs, front), front, inMenu: true,
      readingTime: readingTime(plainText(html)),
    });
  }

  /* — страны — */
  const countries = countryFiles.map(({ abs, front, body }) => {
    const slug = front.slug || slugify(front.title);
    const { html, toc } = polish(renderMarkdown(body), COUNTRY_SECTIONS.map(s => s.id));
    const sections = COUNTRY_SECTIONS.map(s => ({ level: 2, text: s.id === 'country-commanders' ? 'Командующие' : s.title, id: s.id }));
    return {
      kind: 'country', title: front.title, slug, url: `/countries/${slug}/`,
      category: catById.countries, order: Number(front.order ?? 100),
      summary: front.summary || '', html, toc: [sections[0], ...toc, ...sections.slice(1)], updated: fileUpdated(abs, front), front,
      readingTime: readingTime(plainText(html)),
    };
  }).sort((a, b) => a.order - b.order || a.title.localeCompare(b.title, 'ru'));
  countries.forEach(push);

  /* — договоры — */
  const allTreaties = treatyFiles.map(({ abs, front, body }) => {
    const slug = front.slug || slugify(front.title);
    const { html, toc } = polish(renderMarkdown(body));
    return {
      kind: 'treaty', title: front.title, slug, url: `/treaties/${slug}/`,
      category: catById.countries, summary: front.summary || '',
      html, toc, updated: fileUpdated(abs, front), front,
      readingTime: readingTime(plainText(html)),
    };
  });
  allTreaties.forEach(push);
  const treaties = allTreaties.filter(d => !d.front.archived);

  /* — войны и битвы — */
  const allWars = warFiles.map(({ abs, front, body }) => {
    const slug = front.slug || slugify(front.title);
    const { html, toc } = polish(renderMarkdown(body));
    return {
      kind: 'war', title: front.title, slug, url: `/wars/${slug}/`,
      category: catById.lore, order: Number(front.order ?? 100),
      summary: front.summary || '', html, toc, updated: fileUpdated(abs, front), front,
      readingTime: readingTime(plainText(html)),
    };
  }).sort((a, b) => (a.order ?? 100) - (b.order ?? 100) || a.title.localeCompare(b.title, 'ru'));
  allWars.forEach(push);
  const wars = allWars.filter(d => !d.front.archived);

  /* — новости — */
  const allNews = newsFiles.map(({ file, abs, front, body }) => {
    const slug = front.slug || slugify(path.basename(file, '.md').replace(/^\d{4}-\d{2}-\d{2}-/, ''));
    const { html, toc } = polish(renderMarkdown(body));
    return {
      kind: 'news', title: front.title, slug, url: `/news/${slug}/`,
      category: catById.news, summary: front.summary || '',
      date: front.date ? new Date(front.date) : fileUpdated(abs, front),
      author: front.author || L('news.default_author', 'Хронист'), newsKind: front.kind || 'world',
      html, toc, updated: fileUpdated(abs, front), front,
      readingTime: readingTime(plainText(html)),
    };
  }).sort((a, b) => b.date - a.date);
  allNews.forEach(push);
  const news = allNews.filter(d => !d.front.archived);

  // Архивные материалы сохраняют исходные адреса, типы и связи в атласе.
  for (const doc of docs) {
    if (doc.front.archived && catById.archive) {
      doc.category = catById.archive;
      doc.inMenu = true;
    }
  }

  /* — служебные разделы-каталоги — */
  const indexes = [
    { kind: 'countries-index', title: L('countries.index_title', 'Досье стран'),
      url: '/countries/', category: catById.countries, order: 20, inMenu: true,
      summary: L('countries.index_menu_note', 'Все державы: правление, земли, союзы.') },
    { kind: 'treaties-index', title: L('treaties.index_title', 'Реестр договоров'),
      url: '/treaties/', category: catById.countries, order: 30, inMenu: true,
      summary: L('treaties.index_menu_note', 'Пакты, союзы и то, что от них осталось.') },
    { kind: 'wars-index', title: L('wars.index_title', 'Хроника войн и битв'),
      url: '/wars/', category: catById.lore, order: 5, inMenu: true,
      summary: L('wars.index_menu_note', 'Великие походы, восстания и военные конфликты.') },
    { kind: 'news-index', title: L('news.index_title', 'Мировые новости'),
      url: '/news/', category: catById.news, order: 10, inMenu: true,
      summary: L('news.index_menu_note', 'Что происходит в мире прямо сейчас.') },
  ];
  indexes.forEach(i => push({ ...i, html: '', toc: [], updated: BUILD_TIME, front: {} }));

  /* — меню — */
  const categoryMenus = [...S.categories, ...hiddenCats].map(cat => {
    const url = `/${cat.id}/`;
    const items = docs
      .filter(d => d.inMenu && d.category?.id === cat.id)
      .sort((a, b) => (a.order ?? 100) - (b.order ?? 100) || a.title.localeCompare(b.title, 'ru'))
      .map(d => ({ title: d.title, url: d.url, summary: d.summary }));
    // Если какая-то страница уже стоит на адресе раздела (каталог стран, лента новостей),
    // то отдельный «обзор раздела» не нужен — иначе получится две ссылки на одно и то же.
    return { ...cat, url, items, hasOwnHome: items.some(i => i.url === url) };
  });
  const menu = categoryMenus.filter(cat => !cat.hidden);

  /* — главная — */
  const homeAbs = path.join(CONTENT, 'home.md');
  let home = { front: {}, body: '' };
  if (fs.existsSync(homeAbs)) home = parseFront(fs.readFileSync(homeAbs, 'utf8'), homeAbs);
  const homeDoc = {
    kind: 'home', title: S.site_title, url: '/', category: null,
    html: polish(renderMarkdown(home.body)).html, toc: [],
    updated: fileUpdated(homeAbs, home.front), front: home.front,
    summary: S.description || '',
  };
  const movedAliases = repairPageLinks([...docs, homeDoc], S.site_url);
  if (movedAliases.size) log(`  → Обновлены ссылки на перенесённые страницы: ${movedAliases.size}`);

  /* — вывод — */
  fs.rmSync(DIST, { recursive: true, force: true });
  fs.mkdirSync(DIST, { recursive: true });

  const atlasFile = path.join(CONTENT, 'atlas.yml');
  const atlas = fs.existsSync(atlasFile) ? JSON.parse(yaml.load(fs.readFileSync(atlasFile, 'utf8')).drawing) : {};
  const mapCountries = countries.map(({ slug, title, url, front }) => ({ slug, title, url, flag: front.flag, color: front.color }));
  const maps = docs.filter(d => d.kind === 'page' && d.front.category === 'maps').sort((a,b) => a.order - b.order).map(d => ({
    url: d.url, title: d.title, image: (d.html.match(/<img[^>]+src="([^"]+)"/) || [])[1] || '',
    archived: !!d.front.archived,
    points: (Array.isArray(d.front.map_points) ? d.front.map_points : []).filter(p =>
      p && countries.some(c => c.slug === p.country) && Number.isFinite(p.x) && Number.isFinite(p.y) && p.x >= 0 && p.x <= 100 && p.y >= 0 && p.y <= 100)
      .map(p => ({ x:p.x, y:p.y, url:countries.find(c=>c.slug===p.country).url, title:countries.find(c=>c.slug===p.country).title })),
  }));
  const ctx = { S, menu, categoryMenus, docs, countries, treaties, wars, news, maps, atlas, mapCountries,
    buildTime: BUILD_TIME, L, industrial: ERA === 'xx', hasIndustrialEdition };
  const write = (urlPath, html) => {
    const out = urlPath === '/'
      ? path.join(DIST, 'index.html')
      : path.join(DIST, urlPath.replace(/^\/|\/$/g, ''), 'index.html');
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, html, 'utf8');
  };

  write('/', renderPage(ctx, { ...homeDoc, body: views.home(ctx, homeDoc) }));

  for (const cat of categoryMenus) {
    if (cat.hasOwnHome) continue;          // адрес раздела занят настоящей страницей
    write(cat.url, renderPage(ctx, {
      kind: 'category', title: cat.title, url: cat.url, category: cat,
      summary: cat.intro || '', updated: BUILD_TIME, toc: [],
      body: views.categoryIndex(ctx, cat),
    }));
  }

  for (const d of docs) {
    let body;
    if (d.kind === 'page') body = views.page(ctx, d);
    else if (d.kind === 'country') body = views.country(ctx, d);
    else if (d.kind === 'treaty') body = views.treaty(ctx, d);
    else if (d.kind === 'war') body = views.war(ctx, d);
    else if (d.kind === 'news') body = views.newsItem(ctx, d);
    else if (d.kind === 'countries-index') body = views.countriesIndex(ctx);
    else if (d.kind === 'treaties-index') body = views.treatiesIndex(ctx);
    else if (d.kind === 'wars-index') body = views.warsIndex(ctx);
    else if (d.kind === 'news-index') body = views.newsIndex(ctx);
    write(d.url, renderPage(ctx, { ...d, body }));
  }

  write('/search/', renderPage(ctx, {
    kind: 'search', title: L('search.page_title', 'Поиск по хронике'), url: '/search/',
    summary: L('search.page_note', 'Ищем по всем страницам, странам, договорам и новостям.'),
    updated: BUILD_TIME, toc: [], body: views.searchPage(ctx),
  }));

  write('/library/', renderPage(ctx, {kind:'library',title:'Мой справочник',url:'/library/',updated:BUILD_TIME,toc:[],body:libraryPage()}));
  write('/browse/', renderPage(ctx, {kind:'browse',title:'Все разделы',url:'/browse/',updated:BUILD_TIME,toc:[],body:
    '<header class="phead"><h1>Все разделы</h1></header><p><a class="btn btn--gold" href="/library/">Мой справочник · избранное и офлайн</a></p>'
    + menu.map(c=>views.categoryIndex(ctx,c)).join('')}));
  write('/offline/', renderPage(ctx, {kind:'offline',title:'Нет соединения',url:'/offline/',updated:BUILD_TIME,toc:[],body:
    '<header class="phead"><h1>Вы без интернета</h1><p>Эта страница ещё не сохранена. Откройте одну из загруженных копий или подключитесь к сети.</p></header><p><a class="btn btn--gold" href="/library/">Сохранённые страницы</a></p>'}));

  fs.writeFileSync(path.join(DIST, '404.html'),
    renderPage(ctx, {
      kind: '404', title: L('notfound.title', 'Страница потерялась'), url: '/404.html',
      summary: L('notfound.note', 'Такой записи в хронике нет.'), updated: BUILD_TIME, toc: [],
      body: views.notFound(ctx),
    }), 'utf8');

  /* — поисковый индекс — */
  const index = [
    { u: '/', t: S.site_title, c: 'Главная', s: S.description || '', x: plainText(homeDoc.html) },
    ...docs.filter(d => d.kind !== 'countries-index' && d.kind !== 'treaties-index' && d.kind !== 'wars-index' && d.kind !== 'news-index')
      .map(d => ({
        u: d.url, t: d.title, c: d.category?.title || '', s: d.summary || '',
        h: (d.toc || []).map(x => x.text).join(' \u00b7 '),   // заголовки внутри страницы
        x: documentSearchText(d, true),
        k: d.kind,
        category: d.category?.id || '', updated: new Date(d.updated).toISOString(),
      })),
    /* Раздел, чей адрес занят настоящей страницей, в поиске уже есть — второй
       раз его не показываем, иначе в выдаче будут два одинаковых ответа. */
    ...menu.filter(c => !c.hasOwnHome)
      .map(c => ({ u: c.url, t: c.title, c: 'Раздел', s: c.intro || '', x: '', k: 'category' })),
  ];
  fs.writeFileSync(path.join(DIST, 'search-index.json'), JSON.stringify(index), 'utf8');

  /* — карта сайта, robots, RSS — */
  const base = (S.site_url || '').replace(/\/$/, '');
  const urls = [...new Set(['/', '/search/', '/library/', '/browse/', ...categoryMenus.map(c => c.url), ...docs.map(d => d.url)])];
  fs.writeFileSync(path.join(DIST, 'sitemap.xml'),
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n`
    + urls.map(u => `  <url><loc>${base}${u}</loc></url>`).join('\n') + `\n</urlset>\n`, 'utf8');
  fs.writeFileSync(path.join(DIST, 'robots.txt'),
    `User-agent: *\nAllow: /\nSitemap: ${base}/sitemap.xml\n`
      + (!ERA && hasIndustrialEdition ? `Sitemap: ${base}/xx/sitemap.xml\n` : ''), 'utf8');

  const rssItems = news.slice(0, 20).map(n =>
    `  <item><title>${esc(n.title)}</title><link>${base}${n.url}</link>`
    + `<guid>${base}${n.url}</guid><pubDate>${n.date.toUTCString()}</pubDate>`
    + `<description>${esc(n.summary)}</description></item>`).join('\n');
  fs.writeFileSync(path.join(DIST, 'rss.xml'),
    `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0"><channel>\n`
    + `  <title>${esc(L('news.rss_title', S.site_title + ' — новости'))}</title>\n  <link>${base}/news/</link>\n`
    + `  <description>${esc(S.description || '')}</description>\n${rssItems}\n</channel></rss>\n`, 'utf8');

  /* — страховка от старых адресов: «/base/…» и «/other/…» уводят на новый — */
  const aliasTo = new Map(movedAliases);
  for (const d of docs) {
    if (d.kind !== 'page') continue;
    if (d.category?.id === 'base') aliasTo.set(`/base/${d.slug}/`, d);
    // Пока раздел был удалён, страница жила по адресу /other/…: он уже
    // разошёлся по ссылкам, поэтому оставляем переадресацию.
    aliasTo.set(`/other/${d.slug}/`, d);
  }
  for (const [alias, d] of aliasTo) {
    if (alias === d.url || docs.some(x => x.url === alias)) continue;
    write(alias, `<!doctype html><html lang="ru"><head><meta charset="utf-8">`
      + `<meta http-equiv="refresh" content="0; url=${d.url}">`
      + `<link rel="canonical" href="${d.url}"><title>${esc(d.title)}</title></head>`
      + `<body><p>Страница переехала: <a href="${d.url}">${esc(d.title)}</a></p></body></html>`);
  }

  /* — проверка внутренних ссылок: пишем предупреждения в лог сборки — */
  checkLinks(DIST);

  /* — статика — */
  copyDir(STATIC, DIST);
  unpackAssets();
  for (const dir of ['admin', 'admin-classic']) {
    const src = path.join(ROOT, dir);
    if (fs.existsSync(src)) copyDir(src, path.join(DIST, dir));
  }
  const adminConfig = path.join(DIST, 'admin', 'config.yml');
  if (fs.existsSync(adminConfig)) {
    fs.writeFileSync(adminConfig, industrialAdminConfig(fs.readFileSync(adminConfig, 'utf8')), 'utf8');
  }
  // шпаргалка со значками — рисуется из того же спрайта, что и сайт
  fs.mkdirSync(path.join(DIST, 'admin'), { recursive: true });
  fs.writeFileSync(path.join(DIST, 'admin', 'atlas.json'), JSON.stringify({ maps, countries: mapCountries, base: BASE, layers: atlas }));
  fs.writeFileSync(path.join(DIST, 'admin', 'icons.html'), iconsPage(S.site_title), 'utf8');
  // сырой контент кладём рядом — пригодится для предпросмотра и резервной копии
  copyDir(CONTENT, path.join(DIST, 'content'), ERA ? '' : 'xx');

  // Один список опубликованных адресов для истории, избранного и офлайн-копий.
  for (const file of ['sw.js', 'js/storage.js']) {
    const target = path.join(DIST, file);
    fs.writeFileSync(target, fs.readFileSync(target, 'utf8').replaceAll('__READABLE_PATHS__', JSON.stringify(docs.map(d => d.url))));
  }

  // Если сайт в подпапке — переписываем все корневые ссылки на /Ercyon-site/...
  applyBasePath(DIST, BASE);
  const swPath = path.join(DIST, 'sw.js');
  const versionHash = createHash('sha256').update(fs.readFileSync(path.join(DIST, 'index.html')))
    .update(fs.readFileSync(path.join(DIST, 'search-index.json')))
    .update(fs.readFileSync(swPath));
  for (const folder of ['css','js']) for (const name of fs.readdirSync(path.join(DIST,folder)).sort()) {
    versionHash.update(fs.readFileSync(path.join(DIST,folder,name)));
  }
  const version = versionHash.digest('hex').slice(0,12);
  fs.writeFileSync(swPath, fs.readFileSync(swPath,'utf8').replaceAll('__CACHE_VERSION__', version));

  if (hiddenCats.length) {
    log(`\n  ⚠ Разделы удалены из настроек — из меню и с главной они убраны:`);
    for (const cat of hiddenCats) {
      const inCat = docs.filter(d => d.category?.id === cat.id);
      log(`     «${cat.title}» — страниц осталось: ${inCat.length}`);
      inCat.forEach(d => log(`        ${d.url}   ${d.title}`));
    }
    log('     (адреса не менялись, старые ссылки открываются, страницы находит поиск —');
    log('      но из меню на них больше не попасть. Не нужны — удалите их в панели;');
    log('      нужны — выберите им раздел из списка настроек.)');
  }

  if (lostCover) {
    log(`\n  ⚠ Обложка сезона не найдена: ${lostCover}`);
    log('     (панель сезона на главной обошлась узорной плашкой;');
    log('      загрузите картинку заново в панели → Настройки → Статус сезона)');
  }

  if (orphans.length) {
    log(`\n  ⚠ Страницы без раздела — сложены в «${L('misc.orphan_category', 'Прочее')}»:`);
    orphans.forEach(o => log(`     ${o}`));
    log('     (откройте страницу в панели и выберите ей существующий раздел)');
  }

  const heavy = heavyImages();
  if (heavy.length) {
    log(`\n  ⚠ Тяжёлые картинки — страница с такой открывается на телефоне долго:`);
    heavy.forEach(x => log(`     ${(x.size / 1048576).toFixed(1)} МБ   /img/uploads/${x.name}`));
    log('     (попросите пережать их в webp — вес упадёт в 8–10 раз, вид останется тем же)');
  }

  if (madeVariants.length) {
    log(`\n  + Сделаны версии картинок для телефона (${madeVariants.length}):`);
    madeVariants.forEach(v => log(`     /${v}`));
    log('     (лежат рядом с оригиналом — сохраните их в репозиторий вместе со страницей)');
  }

  if (singleImages.size) {
    log(`\n  ⚠ Картинки без версии для телефона — он скачает их целиком:`);
    [...singleImages].forEach(v => log(`     /${v}`));
    log('     (уменьшенные копии делает ffmpeg: node tools/make-variants.mjs)');
  }

  const pages = urls.length + 1;
  log(`\n  ✔ Собрано за ${Date.now() - t0} мс`);
  log(`    страниц: ${pages}   стран: ${countries.length}   новостей: ${news.length}   договоров: ${treaties.length}`);
  log(`    результат: dist/${ERA ? ERA + '/' : ''}\n`);
}

function industrialAdminConfig(source) {
  const config = yaml.load(source);
  const prefix = location => ERA ? location.replace(/^content\//, 'content/xx/') : location;
  for (const collection of config.collections) {
    if (collection.folder) collection.folder = prefix(collection.folder);
    for (const file of collection.files || []) file.file = prefix(file.file);
    if (!ERA && ['pages', 'treaties', 'wars', 'news'].includes(collection.name)) {
      collection.fields.push({ name: 'archived', label: 'В архиве прошлых сезонов', widget: 'boolean', required: false, default: false });
    }
  }
  const countries = config.collections.find(c => c.name === 'countries');
  const field = (parent, name) => parent.fields.find(f => f.name === name);
  const commanders = field(countries, 'commanders');
  commanders.label = 'Командующие';
  commanders.label_singular = 'командующего';
  commanders.hint = ERA ? `Игровой навык равен уровню × ${INDUSTRIAL_COMMANDER_POINTS}.` : 'Звание для досье. В сюжетном сезоне автоматического бонуса нет.';
  field(commanders, 'image_alt').hint = 'Если текст пуст, используется имя командующего.';
  field(commanders, 'level').options = INDUSTRIAL_COMMANDER_LEVELS.map((rank, level) => ({
    label: ERA ? `${level} — ${rank} (навык ${level * INDUSTRIAL_COMMANDER_POINTS})` : rank, value: level,
  }));
  field(field(field(countries, 'army'), 'units'), 'type').options = [
    { label: 'Не указано', value: '' },
    ...INDUSTRIAL_UNIT_TYPES.map(type => ({ label: UNIT_TYPES[type], value: type })),
  ];
  field(field(countries, 'equipment'), 'category').hint = 'Например связь, транспорт, оснащение, суда.';
  return yaml.dump(config, { lineWidth: -1 });
}

/** Ищет ссылки на несуществующие страницы и печатает их в лог сборки. */
function checkLinks(dist) {
  const pages = [];
  (function walk(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.html')) pages.push(p);
    }
  })(dist);

  const known = new Set(pages.map(p => {
    const u = '/' + path.relative(dist, p).replace(/index\.html$/, '').replace(/\\/g, '/');
    return u.endsWith('/') ? u : u + '/';
  }));
  known.add('/admin/');

  const broken = new Map();
  const SKIP = /^\/(img|css|js|fonts|content|admin|rss|sitemap|robots|manifest|404|search-index)/;
  for (const p of pages) {
    const html = fs.readFileSync(p, 'utf8');
    const from = '/' + path.relative(dist, p).replace(/index\.html$/, '');
    for (const m of html.matchAll(/href="(\/[^"#?]*)"/g)) {
      let href = m[1];
      if (SKIP.test(href)) continue;
      if (!href.endsWith('/')) href += '/';
      if (known.has(href)) continue;
      if (!broken.has(href)) broken.set(href, new Set());
      broken.get(href).add(from);
    }
  }
  if (broken.size) {
    log('\n  ⚠ Ссылки на несуществующие страницы:');
    for (const [href, where] of broken) {
      log(`     ${href}  ←  ${[...where].slice(0, 3).join(', ')}${where.size > 3 ? ` и ещё ${where.size - 3}` : ''}`);
    }
    log('     (сайт соберётся, но эти ссылки приведут читателя на «страница потерялась»)');
  }
}

/** Ключи всех файлов, которые распакуются из assets/*.b64.json в dist/. */
let bundledFiles = null;
function bundled() {
  if (bundledFiles) return bundledFiles;
  bundledFiles = new Set();
  const dir = path.join(ROOT, 'assets');
  if (!fs.existsSync(dir)) return bundledFiles;
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.b64.json'))) {
    try {
      Object.keys(JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')))
        .forEach(k => bundledFiles.add(k.replace(/\\/g, '/')));
    } catch { /* повреждённый набор поймает unpackAssets, здесь молчим */ }
  }
  return bundledFiles;
}

/** Правда ли, что картинки по такому адресу в собранном сайте не будет.
    Файл либо лежит в static/, либо распакуется из assets/*.b64.json. */
function imageMissing(src) {
  const rel = String(src || '').split(/[?#]/)[0].replace(/^\/+/, '');
  if (!rel) return false;
  return !fs.existsSync(path.join(STATIC, rel)) && !bundled().has(rel);
}

/** Картинки из панели приходят с телефона снимками по 2–3 МБ, и страница с такой
    иллюстрацией открывается на мобильном интернете секундами. Пережимать их сама
    сборка не берётся (это разговор про качество), но вес считает и называет вслух. */
function heavyImages(limit = 600 * 1024) {
  const dir = path.join(STATIC, 'img', 'uploads');
  if (!fs.existsSync(dir)) return [];
  const variant = new RegExp(`-(${IMG_STEPS.join('|')})\\.webp$`, 'i');
  return fs.readdirSync(dir)
    .filter(f => /\.(png|jpe?g|gif|webp)$/i.test(f) && !variant.test(f))
    .map(f => ({ name: f, size: fs.statSync(path.join(dir, f)).size }))
    .filter(x => x.size > limit)
    .sort((a, b) => b.size - a.size);
}

/* ═════════════ размеры картинок и версии для телефона ═════════════
   Иллюстрация из панели приходит шириной 1536–1920 точек, а в колонке текста
   занимает 338 точек на телефоне и 672 на большом экране. Поэтому сборка
   узнаёт настоящий размер файла — чтобы место под картинку было занято
   заранее и текст не прыгал, пока она грузится, — и подставляет srcset,
   набор уменьшенных копий, из которых браузер сам берёт нужную.

   Копии лежат рядом с оригиналом: foo.webp → foo-700.webp, foo-1100.webp.
   Копий нет, а ffmpeg в системе есть — сборка сделает их сама (то же самое
   умеет tools/make-variants.mjs). Нет ни копий, ни ffmpeg — картинка
   останется одна: сайт соберётся, просто телефон скачает её целиком. */
export const IMG_STEPS = [700, 1100];
/* Ширина места под картинку: в колонке текста 672 точки, на узком экране —
   вся ширина минус поля. Отсюда браузер и считает, какую копию брать. */
const IMG_SIZES = '(min-width: 44rem) 672px, calc(100vw - 2.4rem)';
const madeVariants = [];
const singleImages = new Set();

const sizeCache = new Map();
/** Настоящие размеры картинки в точках, прочитанные из самого файла. */
function imageSize(abs) {
  if (sizeCache.has(abs)) return sizeCache.get(abs);
  let out = null;
  try {
    const b = fs.readFileSync(abs);
    if (b.length > 32 && b.toString('latin1', 1, 4) === 'PNG')
      out = { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
    else if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP')
      out = webpSize(b);
    else if (b[0] === 0xff && b[1] === 0xd8)
      out = jpegSize(b);
  } catch { /* нечитаемый файл — обойдёмся без размеров */ }
  if (out && !(out.w > 0 && out.h > 0)) out = null;
  sizeCache.set(abs, out);
  return out;
}

/** webp бывает трёх видов, размер лежит в каждом на своём месте. */
function webpSize(b) {
  const kind = b.toString('latin1', 12, 16);
  if (kind === 'VP8X') return { w: (b[24] | b[25] << 8 | b[26] << 16) + 1,
                                h: (b[27] | b[28] << 8 | b[29] << 16) + 1 };
  if (kind === 'VP8 ') return { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
  if (kind === 'VP8L') {
    const n = b.readUInt32LE(21);
    return { w: (n & 0x3fff) + 1, h: (n >> 14 & 0x3fff) + 1 };
  }
  return null;
}

/** У jpeg размер спрятан в кадровом маркере — идём по маркерам до первого SOF. */
function jpegSize(b) {
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) { i++; continue; }
    const m = b[i + 1];
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc)
      return { h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7) };
    i += 2 + b.readUInt16BE(i + 2);
  }
  return null;
}

let ffmpegOk = null;
/** Есть ли чем уменьшать картинки. Спрашиваем один раз за сборку. */
function haveFfmpeg() {
  if (ffmpegOk === null) {
    try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); ffmpegOk = true; }
    catch { ffmpegOk = false; }
  }
  return ffmpegOk;
}

/** Копия картинки шириной w точек рядом с оригиналом. Адрес копии или null. */
export function makeVariant(rel, w) {
  const ext = path.extname(rel);
  const out = `${rel.slice(0, -ext.length)}-${w}.webp`;
  const abs = path.join(STATIC, out);
  if (fs.existsSync(abs)) return out;
  if (!haveFfmpeg()) return null;
  try {
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', path.join(STATIC, rel),
      '-vf', `scale=${w}:-2:flags=lanczos`, '-c:v', 'libwebp',
      '-quality', '86', '-compression_level', '6', '-preset', 'picture', abs], { stdio: 'ignore' });
  } catch { return null; }
  if (!fs.existsSync(abs)) return null;
  madeVariants.push(out);
  return out;
}

/** Копии каких ширин этой картинке нужны: шире оригинала — незачем. */
export function variantSteps(rel) {
  const size = imageSize(path.join(STATIC, rel));
  return size ? IMG_STEPS.filter(w => w < size.w - 40) : [];
}

/** Что дописать картинке из текста страницы: размеры и набор копий. */
export function imgAttrs(src, sizes = IMG_SIZES) {
  const raw = String(src || '').split(/[?#]/)[0];
  if (!raw.startsWith('/')) return '';
  let rel;
  try { rel = decodeURIComponent(raw).replace(/^\/+/, ''); } catch { return ''; }
  const abs = path.join(STATIC, rel);
  if (!fs.existsSync(abs)) return '';
  const size = imageSize(abs);
  if (!size) return '';

  const set = [];
  for (const w of variantSteps(rel)) {
    const v = makeVariant(rel, w);
    if (v) set.push(`${encodeURI('/' + v)} ${w}w`);
  }
  if (set.length) set.push(`${raw} ${size.w}w`);
  else if (size.w > 900) singleImages.add(rel);

  return ` width="${size.w}" height="${size.h}"`
       + (set.length ? ` srcset="${set.join(', ')}" sizes="${esc(sizes)}"` : '');
}

/** Шрифты и картинки оформления лежат текстом в assets/*.b64.json —
    здесь они превращаются обратно в настоящие файлы внутри dist/.
    Подробнее: assets/README.md и tools/pack-assets.mjs */
function unpackAssets() {
  const dir = path.join(ROOT, 'assets');
  if (!fs.existsSync(dir)) return;
  let n = 0;
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.b64.json'))) {
    let bundle;
    try {
      bundle = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    } catch (e) {
      throw new Error(`Файл assets/${f} повреждён: ${e.message}`);
    }
    for (const [rel, b64] of Object.entries(bundle)) {
      const dst = path.join(DIST, rel);
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.writeFileSync(dst, Buffer.from(b64, 'base64'));
      n++;
    }
  }
  if (!n) console.warn('  ⚠ В assets/ нет ни шрифтов, ни картинок — сайт будет без оформления');
}

function applyBasePath(dist, base) {
  if (!base) return;
  const all = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => {
    const p = path.join(d, e.name);
    return e.isDirectory() ? all(p) : [p];
  });
  let n = 0;
  for (const f of all(dist)) {
    const ext = path.extname(f).toLowerCase();
    if (ext === '.html') {
      let h = fs.readFileSync(f, 'utf8');
      h = h.replace(/(\s(?:href|src))="\/(?!\/)/g, `$1="${base}/`);
      /* в srcset адресов несколько через запятую — базу нужно дописать каждому */
      h = h.replace(/(\ssrcset=")([^"]*)"/g, (_, pre, list) =>
        `${pre}${list.replace(/(^|,\s*)\/(?!\/)/g, `$1${base}/`)}"`);
      h = h.replace(/(content="\s*\d+\s*;\s*url=)\/(?!\/)/g, `$1${base}/`);
      fs.writeFileSync(f, h, 'utf8'); n++;
    } else if (ext === '.css') {
      let c = fs.readFileSync(f, 'utf8');
      c = c.replace(/url\((['"]?)\/(?!\/)/g, `url($1${base}/`);
      fs.writeFileSync(f, c, 'utf8'); n++;
    } else if (ext === '.webmanifest') {
      let m = fs.readFileSync(f, 'utf8');
      m = m.replace(/"\/(img|css|js|fonts)\//g, `"${base}/$1/`);
      m = m.replace(/("start_url":\s*")\/(?!\/)/g, `$1${base}/`);
      fs.writeFileSync(f, m, 'utf8'); n++;
    }
  }
  log(`  → база ${base} применена к ${n} файлам`);
}

function copyDir(src, dst, exclude = '') {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    if (e.name === exclude) continue;
    const s = path.join(src, e.name), d = path.join(dst, e.name);
    if (e.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

/* ═════════════════════════ локальный просмотр ═════════════════════════ */

async function serve(port = 4321) {
  const http = await import('node:http');
  const MIME = {
    '.html':'text/html; charset=utf-8', '.css':'text/css; charset=utf-8',
    '.js':'text/javascript; charset=utf-8', '.json':'application/json; charset=utf-8',
    '.svg':'image/svg+xml', '.png':'image/png', '.jpg':'image/jpeg', '.webp':'image/webp',
    '.ico':'image/x-icon', '.woff2':'font/woff2', '.xml':'application/xml; charset=utf-8',
    '.md':'text/plain; charset=utf-8', '.yml':'text/yaml; charset=utf-8',
  };
  http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]);
    let f = path.join(DIST, p);
    if (p.endsWith('/')) f = path.join(f, 'index.html');
    if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) {
      const alt = path.join(DIST, p, 'index.html');
      f = fs.existsSync(alt) ? alt : path.join(DIST, '404.html');
    }
    const body = fs.readFileSync(f);
    res.writeHead(f.endsWith('404.html') ? 404 : 200,
      { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' });
    res.end(body);
  }).listen(port, () => log(`  → http://localhost:${port}`));
}

/* ═════════════════════════ запуск ═════════════════════════ */

/* Собираем только когда файл запустили сам: tools/*.mjs берут отсюда
   отдельные функции, и лишняя сборка им ни к чему. */
if (process.argv[1] && path.resolve(process.argv[1]) === url.fileURLToPath(import.meta.url)) {
  try {
    build();
    if (!ERA && hasIndustrialEdition) {
      execFileSync(process.execPath, [url.fileURLToPath(import.meta.url)], {
        cwd: ROOT, env: { ...process.env, ERCYON_ERA: 'xx' }, stdio: 'inherit',
      });
    }
    if (process.argv.includes('--serve')) await serve();
  } catch (e) {
    console.error('\n  ✖ Сборка не удалась:\n');
    console.error('   ', e.message, '\n');
    process.exit(1);
  }
}
