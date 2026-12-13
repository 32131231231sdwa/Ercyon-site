import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { documentSearchText } from '../lib/search-data.mjs';
import yaml from '../vendor/js-yaml.mjs';

const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const base = (process.env.BASE_PATH || '').replace(/\/$/, '');
const walk = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
  const file = path.join(dir, e.name);
  return e.isDirectory() ? walk(file) : [file];
});

test('все внутренние ссылки опубликованных страниц ведут на существующие файлы и якоря', () => {
  const failures = [];
  for (const file of walk(dist).filter(f => f.endsWith('.html') && !f.includes(`${path.sep}admin`))) {
    const route = '/' + path.relative(dist, file).split(path.sep).join('/');
    const html = fs.readFileSync(file, 'utf8');
    for (const [, href] of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
      const url = new URL(href.replace(/&amp;/g, '&'), `https://site.test${base}${route}`);
      if (url.origin !== 'https://site.test') continue;
      if (base && !url.pathname.startsWith(base + '/')) { failures.push(`${route}: нет базы ${href}`); continue; }
      let target = path.join(dist, decodeURIComponent(url.pathname.slice(base.length)));
      if (fs.existsSync(target) && fs.statSync(target).isDirectory()) target = path.join(target, 'index.html');
      if (!fs.existsSync(target)) { failures.push(`${route}: ${href}`); continue; }
      if (url.hash && target.endsWith('.html')) {
        const id = decodeURIComponent(url.hash.slice(1));
        if (!fs.readFileSync(target, 'utf8').includes(`id="${id}"`)) failures.push(`${route}: якорь ${href}`);
      }
    }
  }
  assert.deepEqual([...new Set(failures)], []);
});

test('поисковый индекс содержит уникальные доступные страницы, включённые в sitemap', () => {
  const index = JSON.parse(fs.readFileSync(path.join(dist, 'search-index.json'), 'utf8'));
  const sitemap = fs.readFileSync(path.join(dist, 'sitemap.xml'), 'utf8');
  assert.ok(index.length > 0);
  assert.equal(new Set(index.map(d => d.u)).size, index.length, 'В поиске нет повторяющихся адресов');
  for (const record of index) {
    assert.equal(typeof record.t, 'string');
    assert.ok(record.t.trim(), record.u);
    assert.match(record.u, /^\/(?!\/)/);
    const url = new URL(record.u, 'https://site.test');
    assert.equal(url.origin, 'https://site.test');
    const file = path.join(dist, decodeURIComponent(url.pathname), 'index.html');
    assert.ok(fs.existsSync(file), record.u);
    const route = record.u.replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
    assert.ok(sitemap.includes(`${route}</loc>`), record.u);
  }
});

test('поисковый индекс хранит конец длинной технической страницы', () => {
  const text = documentSearchText({ kind: 'page', front: {},
    html: '<p>' + 'Описание механики. '.repeat(300) + '</p><p>Завершающее правило</p>' });
  assert.ok(text.includes('Завершающее правило'));
});

test('Ваилна и Вольные Пределы используют календарь XX века, но раздельные статьи и коллекции', () => {
  const main = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
  const modern = fs.readFileSync(path.join(dist, 'xx/index.html'), 'utf8');
  assert.match(main, /href="xx\/">Вольные Пределы/);
  assert.match(main, /workers\.dev\/calendar20" data-command="\/calendar20"/);
  assert.match(main, /data-calendar-quarter>I квартал/);
  assert.ok(main.includes(`href="${base}/season/play/"`));
  assert.ok(main.includes(`href="${base}/countries/join/"`));
  assert.match(modern, /workers\.dev\/calendar20" data-command="\/calendar20"/);
  assert.match(modern, /data-calendar-quarter>I квартал/);
  assert.ok(modern.includes(`href="${base}/xx/season/play/"`));
  assert.ok(modern.includes(`window.__BASE__ = "${base}/xx"`));
  const modernIndex = JSON.parse(fs.readFileSync(path.join(dist, 'xx/search-index.json'), 'utf8'));
  const mainIndex = JSON.parse(fs.readFileSync(path.join(dist, 'search-index.json'), 'utf8'));
  assert.match(modernIndex.find(d => d.u === '/mechanics/research/').s, /XX века/);
  assert.match(mainIndex.find(d => d.u === '/mechanics/research/').s, /Ваилне/);
  assert.equal(mainIndex.find(d => d.u === '/archive/1601-research/').category, 'archive');
  assert.equal(mainIndex.find(d => d.u === '/countries/fabiltaria/').category, 'countries');
  assert.ok(!mainIndex.some(d => d.u === '/countries/verden/'));
  assert.match(modernIndex.find(d => d.u === '/countries/verden/').x, /Земские сапёры/);
  const cms = yaml.load(fs.readFileSync(path.join(dist, 'xx/admin/config.yml'), 'utf8'));
  const collection = cms.collections.find(c => c.name === 'countries');
  assert.equal(collection.folder, 'content/xx/countries');
  const level = collection.fields.find(f => f.name === 'commanders').fields.find(f => f.name === 'level');
  assert.match(level.options[3].label, /навык 12/);
});

test('архив сохраняет адреса, но не попадает в рубрики, действующие договоры и RSS', () => {
  const read = file => fs.readFileSync(path.join(dist, file), 'utf8');
  const archived = ['news/mill-charter', 'treaties/three-seals', 'wars/stone-ford', 'maps/political', 'mechanics/metal'];
  for (const route of archived) {
    assert.match(read(route + '/index.html'), /class="past-issue"/);
    assert.ok(read('archive/index.html').includes(`href="${base}/${route}/"`), route);
    const catalog = read(route.split('/')[0] + '/index.html').split('<main')[1];
    assert.ok(!catalog.includes(`href="${base}/${route}/"`), route);
  }
  assert.doesNotMatch(read('rss.xml'), /mill-charter/);
  const mainCMS = yaml.load(read('admin/config.yml'));
  for (const key of ['pages', 'news', 'wars', 'treaties']) {
    const collection = mainCMS.collections.find(c => c.name === key);
    assert.equal(collection.folder, 'content/' + key);
    assert.ok(collection.fields.some(f => f.name === 'archived' && f.widget === 'boolean'));
  }
});
