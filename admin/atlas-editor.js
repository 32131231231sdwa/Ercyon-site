(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  const embedded = window.parent !== window && params.has('embed');
  const send = (type, value) => parent.postMessage({type, value}, location.origin);
  const stage = $('stage'), sheet = $('sheet'), svg = $('drawing'), paper = $('paper');
  const names = { area: 'Территория', line: 'Граница', pin: 'Метка' };
  const controls = ['label', 'country', 'color', 'opacity', 'dashed', 'hideLabel', 'hideFlag', 'link', 'flag'];
  const modes = document.querySelectorAll('[data-mode]');
  const limit = (v, min, max) => Math.min(max, Math.max(min, v));
  const equal = (a,b) => JSON.stringify(a) === JSON.stringify(b);
  const panel = open => {
    document.querySelector('main').classList.toggle('inspecting', open);
    $('panel').setAttribute('aria-expanded', open);
  };
  $('panel').onclick = () => panel(true);
  $('collapse').onclick = () => panel(false);
  let base, countries, maps, layers, map, original, key, prior;
  let features = [], selected = -1, vertex = -1, mode = 'select', pending = [];
  let past = [], future = [], draftOK = true, ready = false;
  const current = () => features[selected];
  const snapshot = () => structuredClone({ features, selected, mode, pending });
  const layer = () => ({ image: map.image, features });
  const dirty = () => pending.length || !equal(features, original);
  function remember(before) {
    past.push(before);
    if (past.length > 70) past.shift();
    future = [];
  }
  function change(fn) {
    const before = snapshot();
    fn();
    remember(before);
    refresh(true);
  }
  function rewind(from, to) {
    if (!from.length) return;
    to.push(snapshot());
    ({ features, selected, mode, pending } = from.pop());
    vertex = -1;
    refresh(true);
  }
  $('undo').onclick = () => rewind(past, future);
  $('redo').onclick = () => rewind(future, past);
  function storeDraft() {
    try {
      if (dirty()) localStorage.setItem(key, JSON.stringify({image: map.image, original, features, pending, mode}));
      else localStorage.removeItem(key);
      draftOK = true;
    } catch { draftOK = false; }
    $('status').textContent = !draftOK ? 'Браузер не сохранил черновик. Скачайте копию.' : dirty() ?
      'Черновик сохранён на этом устройстве. Для публикации нужна панель редактора.' : 'Открыта исходная карта.';
    $('reset').hidden = !dirty();
  }
  function restore() {
    if (dirty() && !confirm('Заменить текущий рисунок прежним черновиком?')) return;
    if (!equal(prior.original, original) && !confirm('Исходный слой изменился. Открыть старую версию вместо него?')) return;
    change(() => {
      features = prior.features;
      pending = prior.pending || [];
      mode = pending.length ? prior.mode : 'select';
      selected = vertex = -1;
      $('restore').hidden = true;
    });
    panel(false);
  }
  $('restore').onclick = restore;
  $('reset').onclick = () => change(() => {
    features = structuredClone(original); pending = []; mode = 'select'; selected = vertex = -1;
  });
  let zoom = 1, x = 0, y = 0, w = 0, h = 0;
  function render() {
    if (!ready) return;
    const {node, px} = Atlas.render(svg, features, {width:w, height:h, countries, base, edit:true, selected, zoom});
    const f = current();
    if (pending.length) svg.append(node('polyline', {
      points: pending.map(p=>px(p).join(',')).join(' '), stroke:'#8d3a22', 'stroke-width':3,
      fill:mode === 'area' ? '#c257362e' : 'none', 'stroke-linejoin':'round',
    }));
    if (!pending.length && (!f || mode !== 'select')) return;
    const points = pending.length ? pending : f.points;
    const circle = (point, attrs) => {
      const [cx,cy] = px(point);
      svg.append(node('circle', {cx, cy, stroke:'#17392e', 'stroke-width':1.7, fill:'#fff8e5', ...attrs}));
    };
    if (!pending.length && f.type !== 'pin') {
      points.forEach((p,i) => {
        const next = points[i+1] || (f.type === 'area' ? points[0] : null);
        if (!next || distance(px(p), px(next)) < 30) return;
        circle(p.map((v,k)=>(v+next[k])/2), {r:5, 'data-add':i+1, fill:'#9bdfd4'});
      });
    }
    points.forEach((p,i) => circle(p, {r: i === vertex ? 7 : 5, 'data-vertex':i,
      fill: i === vertex || (pending.length && !i) ? '#f9b23b' : '#fff9ec'}));
  }
  function move() {
    const dx = stage.clientWidth - w, dy = stage.clientHeight - h;
    x = dx > 0 ? dx/2 : limit(x, dx-35, 35);
    y = dy > 0 ? dy/2 : limit(y, dy-40, 40);
    sheet.style.transform = 'translate(' + x + 'px,' + y + 'px)';
  }
  function resize(factor = 1, cx = stage.clientWidth/2, cy = stage.clientHeight/2) {
    if (!ready) return;
    const oldW = w, oldH = h;
    zoom = limit(factor, 1, 32);
    const fit = Math.min((stage.clientWidth - 24) / paper.naturalWidth, (stage.clientHeight - 24) / paper.naturalHeight);
    w = paper.naturalWidth * fit * zoom; h = paper.naturalHeight * fit * zoom;
    x = oldW ? cx - (cx-x)*w/oldW : 0;
    y = oldH ? cy - (cy-y)*h/oldH : 0;
    sheet.style.width = w+'px'; sheet.style.height = h+'px';
    $('fit').textContent = Math.round(zoom*100)+'%';
    move(); render();
  }
  new ResizeObserver(() => resize(zoom)).observe(stage);
  $('fit').onclick = () => resize();
  $('in').onclick = () => resize(zoom*1.5);
  $('out').onclick = () => resize(zoom/1.5);
  function list() {
    $('objects').replaceChildren(new Option('Выберите объект', '-1'));
    $('count').textContent = features.length;
    features.forEach((f,i) => {
      const { title } = Atlas.describe(f, countries, base);
      $('objects').add(new Option((i+1) + '. ' + names[f.type] + (title ? ' · ' + title : ''), i));
    });
    $('objects').value = selected;
  }
  function properties() {
    const f = current();
    $('properties').hidden = !f;
    $('intro').hidden = !!f;
    if (!f) return;
    const country = countries.find(c => c.slug === f.country);
    const { ink } = Atlas.describe(f, countries, base);
    $('label').placeholder = country?.title || 'Название на карте';
    $('country').value = country?.slug || '';
    $('color').value = ink;
    $('opacity').value = f.opacity ?? 36;
    $('percent').textContent = $('opacity').value + '%';
    $('fill').hidden = f.type !== 'area';
    $('removePoint').hidden = f.type === 'pin';
    $('removePoint').disabled = vertex < 0 || f.points.length <= Atlas.minimum[f.type];
    for (const id of ['label','link','flag']) {
      $(id).value = f[id] || '';
      $(id).setCustomValidity('');
    }
    for (const id of ['dashed','hideLabel','hideFlag']) {
      $(id).checked = !!f[id];
      $(id).parentElement.hidden = f.type === 'pin' && id !== 'hideFlag';
    }
  }
  function refresh(save = false) {
    const count = pending.length;
    for (const btn of modes) btn.setAttribute('aria-pressed', btn.dataset.mode === mode);
    stage.dataset.mode = mode;
    $('undo').disabled = !past.length;
    $('redo').disabled = !future.length;
    $('cancel').hidden = $('finish').hidden = !count;
    $('finish').disabled = count < Atlas.minimum[mode];
    $('apply').disabled = !ready || !!count;
    $('objects').disabled = !!count;
    $('svgFile').disabled = $('export').disabled = !ready || !!count;
    const guide = {
      area: 'Отметьте не менее трёх точек и нажмите «Готово».',
      line: 'Поставьте две или больше точек, затем нажмите «Готово».',
      pin: 'Укажите место для названия или флага.',
      pan: 'Перетащите карту. Масштаб меняется колёсиком или двумя пальцами.',
      select: current() ? 'Перетаскивайте точки или подпись. Нажмите бирюзовую точку, чтобы добавить вершину.' : 'Выберите объект для правки или создайте новый инструментами сверху.',
    };
    $('hint').textContent = guide[mode] + (count ? ' Точек — '+count : '');
    list(); properties(); render();
    if (save) storeDraft();
  }
  function select(index) {
    selected = index; vertex = -1; mode = 'select';
    refresh();
  }
  $('objects').onchange = () => select(Number($('objects').value));
  function finish() {
    if (!pending.length || pending.length < Atlas.minimum[mode]) return;
    change(() => {
      features.push({ type: mode, points: pending });
      pending = []; mode = 'select'; vertex = -1; selected = features.length - 1;
    });
    panel(true);
  }
  $('finish').onclick = finish;
  $('cancel').onclick = () => change(() => { pending = []; mode = 'select'; });
  for (const btn of modes) btn.onclick = () => {
    if (!ready || btn.dataset.mode === mode) return;
    if (pending.length) { $('hint').textContent = 'Завершите контур или нажмите «Отмена». Для перемещения потяните карту.'; return; }
    mode = btn.dataset.mode; vertex = selected = -1; refresh();
  };
  for (const id of controls) {
    const el = $(id);
    let editing = false;
    el.onblur = el.onchange = () => { editing = false; };
    el.oninput = () => {
      const f = current();
      if (!f) return;
      const value = el.type === 'checkbox' ? el.checked : id === 'opacity' ? el.valueAsNumber : el.value;
      if ((id === 'link' || id === 'flag') && value && !Atlas.address(value, base)) {
        el.setCustomValidity('Укажите https:// или путь с /'); el.reportValidity(); return;
      }
      el.setCustomValidity('');
      if (!editing) remember(snapshot());
      editing = true;
      if (value === '' || value === false) delete f[id]; else f[id] = value;
      if (id === 'country') {
        delete f.color;
        properties();
      }
      $('percent').textContent = $('opacity').value + '%';
      $('undo').disabled = false; $('redo').disabled = true;
      list(); render(); storeDraft();
    };
  }
  $('remove').onclick = () => change(() => {
    features.splice(selected,1);
    selected = vertex = -1;
  });
  $('removePoint').onclick = () => change(() => {
    current().points.splice(vertex,1); vertex = -1;
  });
  const distance = (a,b) => Math.hypot(a[0]-b[0], a[1]-b[1]);
  const local = e => {
    const r = stage.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  const point = ([a,b]) => [(a-x)/w, (b-y)/h].map(v => Math.round(limit(v,0,1)*100000)/1000);
  const pointers = new Map();
  let drag, pinch;
  stage.onwheel = e => {
    if (!ready) return;
    e.preventDefault(); resize(zoom * (e.deltaY<0 ? 1.17 : 1/1.17), ...local(e));
  };
  stage.onpointerdown = e => {
    if (!ready || e.target.closest('button') || e.button !== 0) return;
    stage.setPointerCapture(e.pointerId);
    const p = local(e);
    pointers.set(e.pointerId,p);
    if (pointers.size > 1) {
      if (drag?.before) { features = drag.before.features; render(); }
      drag = null;
      pinch = { start: Math.max(1,distance(...pointers.values())), zoom };
      return;
    }
    const hit = e.target.closest('[data-shape]');
    const attr = e.target.dataset;
    drag = {start:p, last:p, index:hit ? Number(hit.dataset.shape) : -1, onMap:sheet.contains(e.target)};
    if (mode !== 'select') return;
    if (attr.add != null) {
      vertex = Number(attr.add);
      change(() => current().points.splice(vertex,0,point(p)));
      drag = null;
    } else if (attr.vertex != null || hit?.hasAttribute('data-badge')) {
      if (hit) selected = drag.index;
      vertex = attr.vertex != null ? Number(attr.vertex) : current().type === 'pin' ? 0 : -1;
      drag.before = snapshot();
      refresh();
    }
  };
  stage.onpointermove = e => {
    if (!pointers.has(e.pointerId)) return;
    const p = local(e);
    pointers.set(e.pointerId,p);
    if (pinch && pointers.size === 2) {
      const [a,b] = pointers.values();
      resize(pinch.zoom * distance(a,b)/pinch.start, (a[0]+b[0])/2, (a[1]+b[1])/2);
    } else if (drag && (drag.moved || distance(p, drag.start) > 3)) {
      drag.moved = true;
      if (drag.before) {
        if (vertex >= 0) current().points[vertex] = point(p);
        else current().anchor = point(p);
        render();
      } else {
        x += p[0] - drag.last[0]; y += p[1] - drag.last[1]; move();
      }
      drag.last = p;
    }
  };
  stage.onpointercancel = stage.onlostpointercapture = stage.onpointerup = e => {
    if (!pointers.delete(e.pointerId)) return;
    if (pointers.size < 2) pinch = null;
    const d = drag; drag = null;
    if (!d) return;
    if (d.moved && d.before) {
      remember(d.before); refresh(true);
    } else if (!d.moved && !d.before && e.type === 'pointerup') {
      if (mode === 'select') select(d.index);
      else if (mode !== 'pan' && d.onMap) {
        const p = point(d.start);
        if (mode === 'area' && pending.length >= 3 && e.target &&
          distance([pending[0][0]*w/100+x,pending[0][1]*h/100+y],d.start) < 9) finish();
        else if (mode === 'pin') {
          change(() => { features.push({type:'pin', points:[p]}); selected = features.length-1; mode = 'select'; });
          panel(true);
        } else if (!equal(pending.at(-1),p)) change(() => pending.push(p));
      }
    }
  };
  document.addEventListener('keydown', e => {
    if (e.target.matches('input,select,textarea')) return;
    if ((e.ctrlKey || e.metaKey) && ['KeyY','KeyZ'].includes(e.code)) {
      e.preventDefault(); $(e.shiftKey || e.code === 'KeyY' ? 'redo' : 'undo').click();
    } else if (e.key === 'Enter' && pending.length && !e.target.matches('button')) finish();
    else if (e.key === 'Delete' && current()) $(vertex < 0 ? 'remove' : 'removePoint').click();
    else if (e.key === 'Escape') {
      if (pending.length) $('cancel').click(); else { panel(false); select(-1); }
    }
  });
  function download(data, type, ext) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([data], { type }));
    a.download = 'atlas-' + map.url.split('/').filter(Boolean).pop() + ext; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  $('export').onclick = () => download(JSON.stringify(layer()), 'application/json', '.json');
  $('svgFile').onclick = () => {
    const copy = document.createElementNS(svg.namespaceURI, 'svg');
    Atlas.render(copy, features, { width: paper.naturalWidth, height: paper.naturalHeight, countries, base });
    copy.querySelectorAll('[href]').forEach(el => el.setAttribute('href', new URL(el.getAttribute('href'), location.href).href));
    download(new XMLSerializer().serializeToString(copy), 'image/svg+xml', '.svg');
  };
  $('import').onclick = () => $('file').click();
  $('file').onchange = async () => {
    const file = $('file').files[0];
    if (!file) return;
    $('file').value = '';
    try {
      if (file.size > 5000000) throw Error();
      const data = JSON.parse(await file.text());
      if (!Atlas.valid(data.features) || data.image !== map.image) throw Error();
      if (!confirm('Заменить объекты этой карты данными из файла?')) return;
      change(() => {features = data.features; pending = []; mode = 'select'; selected = vertex = -1;});
      panel(false);
    } catch { $('status').textContent = 'Нужна копия этой карты в формате JSON до 5 МБ.'; }
  };
  function openMap(url) {
    map = maps.find(m => m.url === url) || maps[0];
    $('maps').value = map.url;
    key = 'ercyon:' + base + ':atlas:' + map.url;
    const saved = layers[map.url];
    const replaced = saved && saved.image !== map.image;
    original = replaced ? [] : saved?.features || [];
    if (!Atlas.valid(original)) throw Error('Не удалось прочитать слой карты.');
    ready = false;
    $('sheet').hidden = true;
    $('apply').disabled = true;
    $('hint').textContent = 'Загрузка…';
    $('reset').hidden = $('restore').hidden = true;
    features = structuredClone(original); pending = []; mode = 'select'; prior = null;
    past = []; future = []; selected = vertex = -1; w = h = 0;
    panel(false);
    try { prior = JSON.parse(localStorage.getItem(key)); } catch { /* черновики недоступны */ }
    const usable = prior?.image === map.image && Atlas.valid(prior.features);
    let hint = embedded ? 'После применения сохраните запись в панели.' : 'Черновик сохраняется в этом браузере.';
    if (usable && equal(features, prior.features) && !prior.pending.length) {
      prior = null;
      try { localStorage.removeItem(key); } catch { /* storage unavailable */ }
    }
    if (usable && prior && equal(prior.original, original)) {
      features = prior.features; pending = prior.pending;
      mode = pending.length ? prior.mode : 'select';
      hint = 'Открыт ваш черновик. Он ещё не опубликован.';
      $('reset').hidden = false;
    } else if (usable && prior) {
      $('restore').hidden = false;
      hint = 'Карта обновилась. Старый черновик можно открыть вручную.';
      panel(true);
    }
    if (replaced) hint = 'Подложка изменилась. Применение нового рисунка заменит прежний слой.';
    $('status').textContent = hint;
    paper.onload = () => {
      ready = true; sheet.hidden = false; resize(); refresh();
    };
    paper.onerror = () => { $('hint').textContent = 'Картинка не загрузилась. Выберите другую карту.'; };
    paper.alt = map.title;
    paper.src = Atlas.address(map.image, base);
  }
  $('maps').onchange = () => {
    if (dirty() && !draftOK) { $('maps').value = map.url; panel(true); return; }
    openMap($('maps').value);
  };
  $('close').onclick = () => {
    if (embedded) send('atlas-cancel'); else location.href = base + (map?.url || '/maps/');
  };
  $('apply').onclick = () => {
    if (!ready || pending.length) return;
    const invalid = $('properties').querySelector(':invalid');
    if (invalid || !Atlas.valid(features)) {
      panel(true); $('status').textContent = 'Проверьте ссылки, координаты и число точек.'; invalid?.reportValidity(); return;
    }
    if (!embedded) {
      if (dirty() && !draftOK) { panel(true); return; }
      location.href = base + '/admin/?atlas=' + encodeURIComponent(map.url) + '#/collections/atlas/entries/borders';
      return;
    }
    if (layers[map.url] && layers[map.url].image !== map.image && !confirm('Заменить слой прежней подложки новым?')) return;
    send('atlas-apply', JSON.stringify({ ...layers, [map.url]:layer() }));
  };
  async function start() {
    const response = await fetch('atlas.json', {cache:'no-store'});
    if (!response.ok) throw Error('Не удалось загрузить список карт.');
    ({base, countries, maps, layers} = await response.json());
    maps = maps.filter(m => Atlas.address(m.image, base));
    if (!maps.length) throw Error('Опубликуйте страницу в разделе карт с изображением.');
    for (const m of maps) $('maps').add(new Option(m.title, m.url));
    $('country').add(new Option('Без досье',''));
    for (const c of countries) $('country').add(new Option(c.title, c.slug));
    if (embedded) {
      $('apply').textContent = 'Применить';
      const value = await new Promise(resolve => {
        window.addEventListener('message', e => {
          if (e.source !== parent || e.origin !== location.origin) return;
          if (e.data?.type === 'atlas-init') resolve(e.data.value);
          if (e.data?.type === 'atlas-conflict') $('hint').textContent = 'Запись изменилась. Закройте редактор и откройте её заново.';
        });
        send('atlas-ready');
      });
      layers = JSON.parse(value);
    }
    openMap(params.get('map'));
  }
  start().catch(error => { $('hint').textContent = 'Не удалось открыть редактор. ' + error.message; });
})();
