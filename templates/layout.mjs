/**
 * Каркас страницы: шапка, боковое меню, хлебные крошки, подвал, поиск.
 * Всё, что видно на каждой странице, живёт здесь.
 *
 * Ни одной надписи «на месте» — все берутся из content/settings.yml
 * (блок labels), поэтому их можно править из панели с телефона.
 */
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';
import { BASE, esc, humanDate } from '../build.mjs';
import { newspaperHeader } from './newspaper.mjs';
import { mobileDock, readerTools, searchFilters } from './companion.mjs';

const HERE = path.dirname(url.fileURLToPath(import.meta.url));
const SPRITE_RAW = fs.readFileSync(path.join(HERE, '..', 'static', 'img', 'decor', 'sprite.svg'), 'utf8')
  .replace(/<\?xml[^>]*\?>\s*/, '');

/* Спрайт целиком — 15 КБ, и он вшит в каждую страницу, а нужны ей десяток
   значков. Поэтому в разметку идёт метка, а на её место встают только те
   символы, на которые страница правда ссылается (и те, что они тянут за собой:
   один значок может состоять из другого). Общий <defs> со стилями остаётся
   всегда — без него линии значков теряют цвет и толщину. */
const SPRITE_HEAD = (SPRITE_RAW.match(/^<svg[^>]*>/) || [
  '<svg xmlns="http://www.w3.org/2000/svg" style="display:none" aria-hidden="true" focusable="false">',
])[0];
const SPRITE_DEFS = (SPRITE_RAW.match(/<defs>[\s\S]*?<\/defs>/) || [''])[0];
const SYMBOLS = new Map(
  [...SPRITE_RAW.matchAll(/<symbol id="([^"]+)"[\s\S]*?<\/symbol>/g)].map(m => [m[1], m[0]]));
const SPRITE_SLOT = '<!--значки страницы-->';

function spriteFor(html) {
  const want = new Set();
  const add = id => {
    if (!SYMBOLS.has(id) || want.has(id)) return;
    want.add(id);
    for (const m of SYMBOLS.get(id).matchAll(/(?:xlink:)?href="#([^"]+)"/g)) add(m[1]);
  };
  for (const m of html.matchAll(/(?:xlink:)?href="#([^"]+)"/g)) add(m[1]);
  if (!want.size) return '';
  const list = [...SYMBOLS].filter(([id]) => want.has(id)).map(([, markup]) => markup);
  return `${SPRITE_HEAD}${SPRITE_DEFS}${list.join('')}</svg>`;
}

/* Лоза вдоль полей листа — несколько одинаковых звеньев подряд, чтобы тянулась непрерывно */
const VINE = '<svg viewBox="0 0 60 300" preserveAspectRatio="none"><use href="#d-vine"/></svg>'.repeat(7);

export const icon = (id, cls = 'ico') =>
  `<svg class="${cls}" aria-hidden="true"><use href="#${id}"/></svg>`;


/* Состояние сезона → класс, который красит точку. Одна таблица на весь сайт:
   ею пользуются и боковое меню, и панель сезона на главной. */
export const STATE_CLASS = { idet: 'is-live', nabor: 'is-open', pauza: 'is-paused', zavershen: 'is-done' };
export const stateClass = state => STATE_CLASS[state] || 'is-live';

/* ─────────────────────────── меню ─────────────────────────── */

function navHtml(menu, current, L) {
  return menu.map(cat => {
    const active = cat.items.some(i => i.url === current) || current === cat.url;
    /* Раздел из одной страницы, которая и есть его лицо («Правила»), рисуем
       обычной ссылкой: раскрывать в нём нечего, а лишняя стрелка только путает. */
    if ((cat.hasOwnHome && cat.items.length === 1) || cat.id === 'archive') {
      return `<a class="nav__link" href="${cat.url}"${
        cat.url === current ? ' aria-current="page"' : ''}>
        ${icon(`i-${cat.icon || 'leaf'}`, 'nav__ico')}
        <span class="nav__title">${esc(cat.title)}</span>
      </a>`;
    }
    const items = cat.items.map(i =>
      `<li><a href="${i.url}"${i.url === current ? ' aria-current="page"' : ''}>${esc(i.title)}</a></li>`
    ).join('');
    return `<div class="nav__group${active ? ' is-open' : ''}">
      <button class="nav__toggle" aria-expanded="${active}">
        ${icon(`i-${cat.icon || 'leaf'}`, 'nav__ico')}
        <span class="nav__title">${esc(cat.title)}</span>
        ${icon('i-chevron', 'nav__chev')}
      </button>
      <ul class="nav__list">
        ${cat.hasOwnHome ? '' :
          `<li class="nav__all"><a href="${cat.url}"${cat.url === current ? ' aria-current="page"' : ''}>${
            esc(L('nav.overview', 'Обзор раздела'))}</a></li>`}
        ${items}
      </ul>
    </div>`;
  }).join('');
}

/* ─────────────────────── хлебные крошки ─────────────────────── */

/* Раздел, которого нет в настройках, живёт без обзорной страницы: его крошка
   остаётся для порядка, но ссылкой не становится — иначе поведёт в 404.
   Поэтому крошки спрашивают у сборки, существует ли адрес. */
function crumbs(doc, L, exists) {
  const parts = [{ t: L('nav.home', 'Главная'), u: '/' }];
  if (doc.category) parts.push({ t: doc.category.title, u: `/${doc.category.id}/` });
  const last = doc.url !== '/' ? doc.title : null;

  const seen = new Set();
  const links = parts
    .filter(p => p.u !== doc.url && !seen.has(p.u) && seen.add(p.u))
    .map(p => exists(p.u)
      ? `<li><a href="${p.u}">${esc(p.t)}</a></li>`
      : `<li>${esc(p.t)}</li>`).join('');
  return `<nav class="crumbs" aria-label="Вы здесь"><ol>${links}${
    last ? `<li aria-current="page">${esc(last)}</li>` : ''}</ol></nav>`;
}

/* ─────────────────────── оглавление ─────────────────────── */

function tocHtml(toc, L) {
  if (!toc || toc.length < 3) return '';
  return `<aside class="toc" aria-label="Содержание страницы">
    <div class="toc__head">${esc(L('nav.toc_head', 'На этой странице'))}</div>
    <ul>${toc.map(h =>
      `<li class="toc__l${h.level}"><a href="#${h.id}">${esc(h.text)}</a></li>`).join('')}</ul>
  </aside>`;
}

/* ─────────────────────────── страница ─────────────────────────── */

export function renderPage(ctx, doc) {
  const { S, menu, L } = ctx;
  const isHome = doc.url === '/';
  const isMap = doc.kind === 'page' && doc.front?.category === 'maps';
  /* Какие адреса сборка действительно напишет: страницы и обзоры разделов. */
  const exists = u => u === '/' || ctx.docs.some(d => d.url === u) || (ctx.categoryMenus || menu).some(c => c.url === u);
  const title = isHome
    ? `${S.site_title} — ${S.motto}`
    : `${doc.title} — ${S.site_title}`;
  const desc = doc.summary || S.description || '';
  const base = (S.site_url || '').replace(/\/$/, '');

  /* Надписи, которые нужны скриптам поиска */
  const jsLabels = {
    hint: L('nav.search_hint', 'Начните печатать — ищем по всем разделам сайта.'),
    nothing: L('nav.search_nothing', 'По запросу «{q}» ничего не нашлось. Попробуйте другое слово.'),
  };

  const html = `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
${(isHome || doc.url === '/mechanics/calendar/') && S.season?.calendar_url ? `<meta name="ercyon-calendar" content="${esc(S.season.calendar_url)}" data-command="${esc(S.season.calendar_command || '/calendar')}">` : ''}
<meta name="theme-color" content="#14352A">
<meta property="og:type" content="website">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:image" content="${base}/img/${ctx.industrial ? 'og-image.jpg' : 'ercyon-news.jpg'}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${ctx.industrial ? esc(S.site_title) : 'Эрцион — Вести Ваилны. Град-Пальяр в начале XX века.'}">
<meta property="og:url" content="${base}${doc.url}">
<meta property="og:site_name" content="${esc(S.site_title)}">
<meta name="twitter:card" content="summary_large_image">
<link rel="canonical" href="${base}${doc.url}">
<link rel="icon" href="/img/favicon.ico" sizes="any">
<link rel="icon" href="/img/favicon-32.png" type="image/png">
<link rel="apple-touch-icon" href="/img/apple-touch-icon.png">
<link rel="manifest" href="/manifest.webmanifest">
<link rel="preload" as="font" type="font/woff2" href="/fonts/cormorant-600-n-cyrillic.woff2" crossorigin>
<link rel="preload" as="font" type="font/woff2" href="/fonts/ptserif-400-n-cyrillic.woff2" crossorigin>
<link rel="stylesheet" href="/css/fonts.css">
<link rel="stylesheet" href="/css/site.css">
<link rel="stylesheet" href="/css/mobile.css">
${ctx.industrial ? '' : '<link rel="stylesheet" href="/css/newspaper.css">'}
${isMap ? '<link rel="stylesheet" href="/css/atlas.css">' : ''}
</head>
<body class="${isHome ? 'is-home' : ''}" data-cat="${doc.category?.id || ''}">
${SPRITE_SLOT}
<a class="skip" href="#main">Перейти к содержанию</a>

${ctx.industrial ? `<header class="topbar">
  <button class="topbar__btn" id="burger" aria-label="Открыть меню" aria-expanded="false" aria-controls="sidebar">
    ${icon('i-menu', 'ico ico--lg')}
  </button>
  <a class="topbar__brand" href="/">
    <img src="/img/logo-96.webp" width="34" height="34" alt="" class="topbar__logo">
    <span>${esc(S.site_title)}</span>
  </a>
  <button class="topbar__btn" id="searchBtn" aria-label="${esc(L('nav.search_button', 'Поиск по сайту'))}">
    ${icon('i-search', 'ico ico--lg')}
  </button>
</header>` : newspaperHeader(ctx, doc)}

<div class="shell">

  <aside class="sidebar" id="sidebar" aria-label="Разделы сайта">
    <div class="sidebar__inner">
      <button class="sidebar__close" id="navClose" aria-label="Закрыть меню">
        ${icon('i-close', 'ico ico--lg')}
      </button>
      <a class="sidebar__brand" href="/">
        <img src="/img/logo-128.webp" width="60" height="60" alt="">
        <span class="sidebar__name">${esc(S.site_title)}</span>
        <span class="sidebar__sub">${esc(S.site_subtitle || '')}</span>
      </a>

      <button class="sidebar__search" id="searchBtn2">
        ${icon('i-search')}<span>${esc(L('nav.search_button', 'Поиск по сайту'))}</span><kbd>/</kbd>
      </button>
      <a class="sidebar__search" href="/library/" style="text-decoration:none">${icon('i-book')}<span>Мой справочник</span></a>

      <nav class="nav" aria-label="Основное меню">${navHtml(menu, doc.url, L)}</nav>

      <a class="tg" href="${esc(S.telegram_url || '#')}" target="_blank" rel="noopener noreferrer">
        ${icon('i-telegram')}<span>${esc(S.telegram_label || 'В группу')}</span>
      </a>
    </div>
  </aside>

  <div class="scrim" id="scrim" hidden></div>

  <main class="main" id="main">
    <span class="vine vine--left" aria-hidden="true">${VINE}</span>
    <span class="vine vine--right" aria-hidden="true">${VINE}</span>

    ${isHome ? '' : crumbs(doc, L, exists)}
    ${doc.category?.id === 'archive' && doc.url !== '/archive/' ? '<p class="past-issue">Архив прошлых сезонов · <a href="/season/">К сюжету Ваилны →</a></p>' : ''}
    ${readerTools(doc)}
    ${doc.body}

    ${isHome ? '' : `<div class="updated">${icon('i-clock', 'ico ico--sm')}
      <span>${esc(L('nav.updated', 'Обновлено:'))} <time datetime="${
        new Date(doc.updated).toISOString()}">${humanDate(doc.updated)}</time></span>
    </div>`}

    <footer class="foot">
      <svg class="foot__rule" aria-hidden="true"><use href="#d-divider"/></svg>
      ${!ctx.industrial && ctx.hasIndustrialEdition && isHome ? '<p><a href="xx/">Вольные Пределы · отдельная редакция XX века →</a></p>' : ''}
      <p class="foot__note">${esc(S.footer_note || '')}</p>
      <p class="foot__links">
        <a href="/">${esc(L('nav.foot_home', 'Главная'))}</a> ·
        <a href="/search/">${esc(L('nav.foot_search', 'Поиск'))}</a> ·
        <a href="${esc(S.telegram_url || '#')}" target="_blank" rel="noopener noreferrer">Telegram</a> ·
        <a href="/admin/">${esc(L('nav.foot_admin', 'Панель редактора'))}</a>
      </p>
    </footer>
  </main>

  ${tocHtml(doc.toc, L)}
</div>

${mobileDock(doc)}
<div class="toast" id="siteToast" role="status" hidden></div>
<div class="finder" id="finder" hidden role="dialog" aria-modal="true" aria-label="${
  esc(L('nav.search_button', 'Поиск по сайту'))}">
  <div class="finder__panel">
    <div class="finder__bar">
      ${icon('i-search', 'ico')}
      <input type="search" id="finderInput" placeholder="${
        esc(L('nav.search_placeholder', 'Искать по сайту…'))}"
             aria-label="${esc(L('nav.search_button', 'Поиск по сайту'))}"
             autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search">
      <button class="finder__close" id="finderClose" aria-label="Закрыть поиск">${icon('i-close', 'ico')}</button>
    </div>
    ${searchFilters(ctx)}
    <div class="finder__results" id="finderResults" aria-live="polite">
      <p class="finder__hint">${esc(jsLabels.hint)}</p>
    </div>
  </div>
</div>

<script>window.__BASE__ = ${JSON.stringify(BASE)}; window.__L = ${JSON.stringify(jsLabels)};</script>
<script>window.__PAGE__ = ${JSON.stringify({url:doc.url,title:doc.title,kind:doc.kind,updated:doc.updated}).replace(/</g,'\\u003c')};</script>
<script src="/js/storage.js" defer></script>
<script src="/js/app.js" defer></script>
<script src="/js/companion.js" defer></script>
${(isHome || doc.url === '/mechanics/calendar/') && S.season?.calendar_url ? '<script src="/js/calendar.js" defer></script>' : ''}
${isMap ? `<script>window.__MAPS__ = ${JSON.stringify({ maps: ctx.maps, layers: ctx.atlas, countries: ctx.mapCountries }).replace(/</g,'\\u003c')};</script>
<script src="/js/atlas.js" defer></script><script src="/js/maps.js" defer></script>` : ''}
<script src="/js/offline.js" defer></script>
</body>
</html>`;
  return html.replace(SPRITE_SLOT, () => spriteFor(html));
}
