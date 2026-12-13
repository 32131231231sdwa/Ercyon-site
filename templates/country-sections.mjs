import { esc } from '../build.mjs';
import { icon } from './layout.mjs';
import { illustration, mediaImage } from './media.mjs';
import { COUNTRY_SECTIONS, COMMANDER_LEVELS, INDUSTRIAL_COMMANDER_LEVELS, INDUSTRIAL_COMMANDER_POINTS, COMMANDER_STATUSES, UNIT_TYPES,
  countryData, commanderLevel, nonNegativeNumber, hasValue } from '../lib/country-data.mjs';

const number = value => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 3 }).format(value);
const amount = (value, unit = '') => {
  const n = nonNegativeNumber(value);
  return n === null ? 'Не указано' : `${number(n)}${unit ? ` ${unit}` : ''}`;
};
const facts = rows => {
  const items = rows.filter(([, value]) => hasValue(value));
  return items.length ? `<dl class="dossier-facts">${items.map(([label, value]) =>
    `<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`).join('')}</dl>` : '';
};
const note = value => hasValue(value) ? `<p class="dossier-note">${esc(value)}</p>` : '';
const empty = text => `<p class="dossier-empty">${esc(text)}</p>`;
const section = ({ id, title, icon: symbol }, content) => {
  return `<section class="dossier-section" data-country-panel="${id}" aria-labelledby="${id}">
    <h2 class="dossier-heading" id="${id}">${icon(`i-${symbol}`)}${title}<a class="anchor" href="#${id}" aria-label="Ссылка на раздел «${title}»">§</a></h2>
    ${content}</section>`;
};

const industrialSections = COUNTRY_SECTIONS.map(s => s.id === 'country-commanders' ? { ...s, title: 'Командующие' } : s);

export function countryNavigation(industrial = false) {
  const sections = industrial ? industrialSections : COUNTRY_SECTIONS;
  return `<nav class="dossier-nav" aria-label="Разделы досье страны">${sections.map(s =>
    `<a href="#${s.id}">${icon(`i-${s.icon}`, 'ico ico--sm')}<span>${s.title}</span></a>`).join('')}</nav>`;
}

export function countrySections(front, industrial = false, narrative = false) {
  const { commanders, army, units, equipment, stock, resources, total, partial } = countryData(front);
  const ranks = industrial ? INDUSTRIAL_COMMANDER_LEVELS : COMMANDER_LEVELS;
  const pointsPerLevel = industrial ? INDUSTRIAL_COMMANDER_POINTS : 10;
  const sections = industrial ? industrialSections : COUNTRY_SECTIONS;
  const commanderCards = commanders.map(c => {
    const level = commanderLevel(c.level);
    const status = COMMANDER_STATUSES[c.status];
    return `<article class="dossier-card">
      <div class="dossier-card__head"><h3>${esc(c.name)}</h3>${status ? `<span class="pill pill--${status[1]}">${status[0]}</span>` : ''}</div>
      ${hasValue(c.title) ? `<p class="dossier-card__subtitle">${esc(c.title)}</p>` : ''}
      ${illustration(c)}
      <div class="commander-rank"><span>${level === null ? 'Уровень не указан' : `Уровень ${level} · ${ranks[level]}`}</span>
      ${!narrative && level !== null ? `<strong>Навык +${level * pointsPerLevel}</strong>` : ''}</div>
      ${facts([['Специализация', c.specialty], ['Командует', c.assignment]])}${note(c.notes)}
    </article>`;
  }).join('');
  const commanderHelp = narrative ? '' : `<details class="dossier-help"><summary>Уровни и тактический навык</summary>
    <p>${industrial ? 'В расчёт конфликта входит навык одного назначенного командующего.' : 'Тактический бросок: d100 + навык генерала.'} Навык равен уровню × ${pointsPerLevel}.</p>
    <ol start="0">${ranks.map((title, level) => `<li>${title} — навык ${level * pointsPerLevel}</li>`).join('')}</ol>
    <a href="/mechanics/war/">Правила ведения войн</a></details>`;

  const unitCards = units.map(u => `<details class="dossier-card unit-card">
    <summary>${mediaImage(u.image, { alt: u.image_alt || `Иллюстрация: ${u.name}`, className: 'unit-thumb', sizes: '48px' })}<span class="unit-name">${esc(u.name)}</span><span class="tag">${esc(UNIT_TYPES[u.type] || u.type || 'Тип не указан')}</span><span class="unit-count">${amount(u.count, 'чел.')}</span></summary>
    ${illustration(u)}${facts([['Бойцов / экипаж', amount(u.count, 'чел.')], ['Командир', u.commander], ['Расположение', u.location],
      ['Подготовка', u.training], ['Вооружение', u.equipment]])}${note(u.notes)}</details>`).join('');
  const armyFacts = facts([
    ['Численность по указанным отрядам', total === null ? 'Не указана' : `${number(total)} чел.${partial ? ' (данные неполные)' : ''}`],
    ['Резерв', hasValue(army.reserve) ? amount(army.reserve, 'чел.') : null],
    ['Боевой дух', army.morale], ['Снабжение', army.supply],
  ]);

  const equipmentCards = equipment.map(e => `<article class="dossier-card">
    <div class="dossier-card__head"><h3>${esc(e.name)}</h3>${hasValue(e.category) ? `<span class="tag">${esc(e.category)}</span>` : ''}</div>
    ${illustration(e)}
    ${facts([['Количество', amount(e.quantity, e.unit)], ['Материал', e.material], ['Качество', e.quality], ['Выдано', e.assigned_to]])}
    ${note(e.notes)}</article>`).join('');
  const stockCards = stock.map(r => `<article class="dossier-card">
    <h3>${esc(r.name)}</h3>${illustration(r)}${facts([['Запас', amount(r.amount, r.unit)], ['Добыча / доход за ход', r.production],
      ['Расход за ход', r.consumption], ['Расположение', r.location]])}${note(r.notes)}</article>`).join('');

  return section(sections[1], (commanderCards ? `<div class="dossier-grid">${commanderCards}</div>`
    : empty(industrial ? 'Сведения о командующих пока не опубликованы.' : 'Сведения о воеводах пока не опубликованы.')) + commanderHelp)
    + section(sections[2], armyFacts + note(army.notes) + (unitCards ? `<div class="dossier-grid">${unitCards}</div>`
      : empty('Состав армии пока не опубликован.')))
    + section(sections[3], equipmentCards ? `<div class="dossier-grid">${equipmentCards}</div>`
      : empty('Сведения о вооружении и снаряжении пока не опубликованы.'))
    + section(sections[4], (resources.length ? `<div class="dossier-legacy"><h3>Ресурсы из досье</h3><div class="tags">${resources.map(r => `<span class="tag">${esc(r)}</span>`).join('')}</div></div>` : '')
      + (stockCards ? `<div class="dossier-grid">${stockCards}</div>` : empty('Подробный учёт запасов пока не опубликован.')));
}
