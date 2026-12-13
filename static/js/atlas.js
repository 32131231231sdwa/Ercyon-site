// Координаты хранятся в процентах от исходного изображения.
(() => {
  const ns = 'http://www.w3.org/2000/svg';
  const node = (tag, attrs, content) => {
    const el = document.createElementNS(ns, tag);
    for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
    if (content) el.textContent = content;
    return el;
  };
  const color = value => /^#[0-9a-f]{6}$/i.test(value) ? value : '#7b4258';
  const address = (value, base) => {
    if (typeof value !== 'string' || /[\\\s<>]/.test(value)) return '';
    if (/^\/(?!\/)/.test(value)) return base + value;
    if (/^https:\/\//i.test(value)) {
      try { return new URL(value).href; } catch { return ''; }
    }
    return '';
  };
  const validPoint = p => Array.isArray(p) && p.length === 2 && p.every(v => Number.isFinite(v) && v >= 0 && v <= 100);
  const minimum = { area: 3, line: 2, pin: 1 };
  function valid(features) {
    return Array.isArray(features) && features.length <= 600 && features.every(f =>
      f && Object.hasOwn(minimum, f.type) && Array.isArray(f.points) && f.points.length >= minimum[f.type] &&
      f.points.length <= 4000 && f.points.every(validPoint) && (!f.anchor || validPoint(f.anchor)) &&
      ['country', 'label', 'color', 'link', 'flag'].every(k => f[k] == null || (typeof f[k] === 'string' && f[k].length <= 1024)) &&
      (!f.link || address(f.link, '')) && (!f.flag || address(f.flag, '')) &&
      (f.opacity == null || (Number.isFinite(f.opacity) && f.opacity >= 0 && f.opacity <= 100)));
  }
  function describe(feature, countries, base) {
    const country = countries.find(c => c.slug === feature.country);
    return {
      title: feature.label || country?.title || '',
      flag: feature.hideFlag ? '' : address(feature.flag || country?.flag, base),
      link: address(feature.link || country?.url, base),
      ink: color(feature.color || country?.color),
    };
  }
  function center(points) {
    const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
    return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
  }
  // Один и тот же SVG для статьи, полноэкранного просмотра и редактора.
  function render(svg, features, { width, height, countries, base, edit = false, selected = -1, zoom = 1, screen = width / zoom }) {
    svg.setAttribute('viewBox', '0 0 ' + width + ' ' + height);
    svg.setAttribute('preserveAspectRatio', 'none');
    const marks = node('g', {}), shapes = node('g', {});
    svg.replaceChildren(shapes, marks);
    const px = ([x,y]) => [x * width / 100, y * height / 100];
    const unit = width / Math.max(380, Math.min(670, screen)) / Math.pow(zoom, .72);
    features.forEach((f, i) => {
      const { title, link, flag, ink } = describe(f, countries, base);
      const makeGroup = parent => {
        const g = !edit && link ? node('a', { href: link, 'aria-label': title || 'Подробнее' }) : node('g', {});
        g.setAttribute('data-shape', i);
        if (title) g.append(node('title', {}, title));
        parent.append(g);
        return g;
      };
      if (f.type !== 'pin') {
        const area = f.type === 'area';
        const outline = node(area ? 'polygon' : 'polyline', {
          points: f.points.map(p => px(p).join(',')).join(' '),
          fill: area ? ink : 'none', 'fill-opacity': (f.opacity ?? 36) / 100,
          stroke: ink, 'stroke-width': i === selected ? 3 : 2, 'stroke-linejoin': 'round',
          'stroke-linecap': 'round', 'vector-effect': 'non-scaling-stroke',
          'stroke-dasharray': f.dashed ? '7 5' : 'none',
        });
        const g = makeGroup(shapes);
        if (!area) g.append(node('polyline', {points: outline.getAttribute('points'), fill: 'none',
          stroke: 'transparent', 'stroke-width': 14, 'vector-effect': 'non-scaling-stroke'}));
        g.append(outline);
      }
      if (f.type !== 'pin' && (f.hideLabel || (!title && !flag))) return;
      const [x,y] = px(f.type === 'pin' ? f.points[0] : f.anchor || center(f.points));
      const badge = makeGroup(marks);
      badge.setAttribute('transform', 'translate(' + x + ' ' + y + ') scale(' + unit + ')');
      badge.setAttribute('data-badge', '');
      const pin = f.type === 'pin';
      if (pin) badge.append(node('circle', { r: 6, stroke: '#fff9e9', 'stroke-width': 2, fill: ink }));
      if (flag) badge.append(node('image', {href: flag, x: -19, y: pin ? -38 : -29, width: 38, height: 26}));
      if (title) badge.append(node('text', { x: 0, y: pin ? 25 : 15, 'text-anchor': 'middle',
        fill: '#172e26', stroke: '#fff9e9', 'stroke-width': 4, 'paint-order': 'stroke', 'stroke-linejoin': 'round',
        'font-family': 'Georgia, serif', 'font-weight': 700, 'font-size': 17 }, title));
    });
    return { node, px, marks };
  }
  window.Atlas = { render, describe, minimum, valid, color, address, center };
})();
