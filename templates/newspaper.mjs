import { esc, humanDate } from '../build.mjs';
import { icon } from './layout.mjs';
import { mediaImage } from './media.mjs';

export function newspaperHeader({ S, menu, L }, doc) {
  const home = doc.url === '/';
  const season = S.season || {};
  return `<header class="paper-top">
    <div class="paper-tools">
      <button id="burger" aria-label="Открыть меню" aria-controls="sidebar" aria-expanded="false">${icon('i-menu')}<span>Рубрики</span></button>
      <a class="paper-book" href="/library/">${icon('i-book')}<span>Мой справочник</span></a>
      ${home ? '<a class="mobile-join" href="/countries/join/">Вступить в игру →</a>' : ''}
      <a href="${esc(S.telegram_url)}" class="paper-chat" target="_blank" rel="noopener noreferrer">${esc(S.telegram_label)} ↗</a>
      <button id="searchBtn" aria-label="${esc(L('nav.search_button'))}">${icon('i-search')}<span>Поиск</span></button>
    </div>
    <div class="masthead">
      <div class="paper-place"><b>Град-Пальяр</b><span>${esc(S.site_subtitle)}</span></div>
      <a class="mast-brand" href="/" aria-label="${esc(S.site_title)} — первая полоса">
        <img src="/img/ercyon-mark.webp" width="320" height="320" alt="">
        ${home ? `<h1>${esc(S.site_title)}</h1>` : `<strong>${esc(S.site_title)}</strong>`}
      </a>
      ${home ? `<a class="paper-date" href="/mechanics/calendar/" data-calendar-root>
        <b data-calendar-year>${esc(season.year)}</b><span><span data-calendar-quarter>I квартал</span> · <span data-calendar-state>${esc(season.state_label)}</span></span>
        <span class="sr-only" data-calendar-freshness>Календарь мира</span>
      </a>` : `<a class="paper-return" href="/">На первую полосу →</a>`}
    </div>
    <nav class="paper-nav" aria-label="Разделы мира">${menu.map(c =>
      `<a href="${c.url}"${c.id === doc.category?.id ? ' aria-current="true"' : ''}>${esc(c.title)}</a>`).join('')}
    </nav>
  </header>`;
}

export function frontPage(ctx, doc) {
  const { S, docs, news, maps } = ctx;
  const s = S.season || {};
  const firstMap = maps.find(m => !m.archived && m.image);
  const story = docs.find(d => d.url === '/season/');
  const lead = news[0];
  const cover = mediaImage(s.cover, { eager: true, sizes: '(min-width: 62rem) 40vw, 95vw' });
  const articles = [
    [lead || docs.find(d => d.url === '/news/press/'), lead?.newsKind === 'press' ? 'Газета игроков' : lead?.author || 'Редакция', 'news'],
    [docs.find(d => d.url === '/lore/voices/'), 'Общество', 'voices'],
    [docs.find(d => d.url === firstMap?.url), 'Атлас', 'map'],
  ];
  return `<div class="front-spread">
    <section class="season-brief lead-story" aria-labelledby="season-name">
      <div class="lead-text">
        <div class="byline">${esc(s.mode || S.motto)}${s.number ? ' № ' + esc(s.number) : ''}</div>
        <h2 id="season-name">${esc(s.title || S.motto)}</h2>
        <p>${esc(s.about || S.description)}</p>
        ${s.note ? `<p>${esc(s.note)}</p>` : ''}
        ${s.deadline ? `<p>До ${esc(s.deadline)}</p>` : ''}
        ${story ? '<a class="paper-link" href="/season/">Читать сюжет →</a>' : ''}
      </div>
      ${cover ? `<figure>${cover}${s.cover === '/img/grad-palyar.webp' ? '<figcaption>Град-Пальяр. Вид на столицу с реки <span>Рисунок редакции</span></figcaption>' : ''}</figure>` : ''}
    </section>
    <aside class="getting-started">
      <h2>${esc(doc.front.intro_title)}</h2>
      <p>${esc(doc.front.intro_text)}</p>
      <a class="paper-join" href="/countries/join/">Как вступить в игру ${icon('i-arrow')}</a>
      <a href="/season/play/">Первая сцена ${icon('i-arrow')}</a>
      <a href="/mechanics/checks/">Когда нужен ведущий ${icon('i-arrow')}</a>
      <a href="/mechanics/calendar/">Календарь игры ${icon('i-arrow')}</a>
    </aside>
  </div>
  <section class="issue" aria-labelledby="issue-title">
    <h2 class="paper-rule" id="issue-title">В этом номере</h2>
    <div class="issue-columns">${articles.filter(([d]) => d).map(([d, section, kind]) =>
      `<a class="issue-article" href="${d.url}">
        <span class="byline">${esc(section)}</span>
        ${kind === 'map' ? mediaImage(firstMap.image, { sizes:'160px' }) : ''}
        <h3>${esc(d.title)}</h3><p>${esc(d.summary)}</p>
      </a>`).join('')}</div>
  </section>
  ${news.length > 1 ? `<section class="news-digest"><h2 class="paper-rule">Из хроники</h2>${news.slice(1,4).map(n =>
    `<a href="${n.url}">${esc(n.title)} <time>${humanDate(n.date)}</time></a>`).join('')}</section>` : ''}
  <div class="paper-index"><h2 class="paper-rule">Справочник игрока</h2>
    <nav class="quick-grid" aria-label="Быстрые ссылки">
      <a href="/season/launch/">Идеи для сцены</a><a href="/season/registry/">Роли и досье</a>
      <a href="/mechanics/posts/">Как написать пост</a><a href="/news/press/">Как выпустить газету</a>
    </nav>
  </div>`;
}
