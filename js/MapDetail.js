// =====================================================================
// ПОДРОБНАЯ КАРТА ВБЛИЗИ
//
// Издалека карта рисуется лёгкими контурами из RegionsDB. Приблизили —
// подгружаются файлы видимых стран (js/data/detail/XX.js, их готовит
// tools/build_details.js): точные берега и границы, реки, озёра, застройка
// городов и трассы. Выбранная область раскрывается полностью: круг бежит от
// главного города, и под ним проступают улицы-застройка, дороги, железные
// дороги, аэропорты и посёлки.
//
// На правила игры этот слой не влияет: не загрузился — остаётся обычная карта.
// =====================================================================
class MapDetail {
    static HI = 15;             // экранных пикселей в единице карты, с которых нужны точные контуры
    static AMBIENT_MAX = 70;    // сколько областей держать с фоновой подробностью
    static store = new Map();   // область → подробности
    static files = new Map();   // файл → 'loading' | 'ready' | 'failed'
    static waiting = [];

    static add(name, regions) {
        for (const id of Object.keys(regions)) MapDetail.store.set(id, regions[id]);
    }

    static fileOf(id) {
        if (typeof DetailIndex === 'undefined') return null;
        if (!MapDetail.places) {
            MapDetail.places = new Map();
            for (const [file, [, ...numbers]] of Object.entries(DetailIndex)) {
                const cc = file.split('.')[0];
                if (!numbers.length) MapDetail.places.set(cc, file);
                else for (const n of numbers) MapDetail.places.set(`${cc}-${n}`, file);
            }
        }
        return MapDetail.places.get(id) || MapDetail.places.get(id.split('-')[0]) || null;
    }

    // Загрузить файлы областей; done — когда все они пришли или не смогли.
    static need(ids, done) {
        const files = new Set(ids.map(MapDetail.fileOf).filter(Boolean));
        const left = new Set([...files].filter(f => !['ready', 'failed'].includes(MapDetail.files.get(f))));
        if (!left.size) { done(); return; }
        MapDetail.waiting.push({ left, done });
        for (const file of left) {
            if (MapDetail.files.get(file) === 'loading') continue;
            MapDetail.files.set(file, 'loading');
            const script = document.createElement('script');
            const finish = state => {
                MapDetail.files.set(file, state);
                script.remove();
                // связь пропала — попробуем ещё раз позже
                if (state === 'failed') setTimeout(() => MapDetail.files.delete(file), 20000);
                for (const w of MapDetail.waiting) w.left.delete(file);
                const ready = MapDetail.waiting.filter(w => !w.left.size);
                MapDetail.waiting = MapDetail.waiting.filter(w => w.left.size);
                for (const w of ready) w.done();
            };
            script.onload = () => finish('ready');
            script.onerror = () => finish('failed');
            script.src = `js/data/detail/${file}.js?v=${DetailIndex[file][0]}`;
            document.head.appendChild(script);
        }
    }

    constructor(map) {
        this.map = map;
        this.hi = new Set();            // области с точным контуром
        this.ambient = new Map();       // область → <g> фоновой подробности
        this.lines = new Map();         // 'a|b' → точная линия границы
        this.low = new Map();           // 'a|b' → линии обычной карты
        for (const line of map.borders) {
            const key = MapDetail.pair(line.a, line.b);
            if (!this.low.has(key)) this.low.set(key, []);
            this.low.get(key).push(line);
        }
        this.towns = [];
    }

    static pair(a, b) { return a < b ? `${a}|${b}` : `${b}|${a}`; }

    path(cls, d, parent) {
        const el = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        el.setAttribute('class', cls);
        el.setAttribute('d', d);
        parent.appendChild(el);
        return el;
    }

    // Камера остановилась: что видно и насколько подробно это нужно.
    update() {
        const map = this.map, near = map.pxPerUnit >= MapDetail.HI * (this.active ? 0.85 : 1);
        if (!near) { this.release(); return; }
        const visible = map.cullRegions.filter(r => r.vis).map(r => r.id);
        this.wanted = visible;
        const ticket = this.ticket = {};
        MapDetail.need(visible, () => { if (this.ticket === ticket) this.apply(visible); });
    }

    apply(visible) {
        this.active = true;
        const todo = visible.filter(id => !this.hi.has(id) && MapDetail.store.get(id)?.p);
        const step = () => {
            if (!this.active) return;
            for (const id of todo.splice(0, 10)) {
                this.map.setShape(id, MapDetail.store.get(id).p);
                this.hi.add(id);
                this.addLines(id);
            }
            for (const id of visible) if (this.hi.has(id)) this.addAmbient(id);
            if (todo.length) { requestAnimationFrame(step); return; }
            // файлы не пришли — остаётся обычная карта с обычными реками
            this.map.svg.classList.toggle('detailed', this.hi.size > 0);
            this.trim(new Set(visible));
        };
        step();
    }

    release() {
        this.ticket = null;
        if (!this.active) return;
        this.active = false;
        this.map.svg.classList.remove('detailed');
        for (const id of this.hi) this.map.setShape(id, RegionsDB[id].path);
        this.hi.clear();
        for (const [key, line] of this.lines) { line.el.remove(); for (const l of this.low.get(key) || []) l.el.style.display = ''; }
        this.lines.clear();
        for (const g of this.ambient.values()) g.remove();
        this.ambient.clear();
    }

    // Точная граница двух областей — когда точны обе.
    addLines(id) {
        const add = (owner, a, b) => {
            const key = MapDetail.pair(a, b);
            if (this.lines.has(key)) return;
            const d = (MapDetail.store.get(owner)?.b || []).filter(x => MapDetail.pair(x[0], x[1]) === key).map(x => x[2]).join('');
            if (!d) return;
            const line = { el: this.path('', d, this.map.borderLayer), a, b, on: false };
            this.lines.set(key, line);
            for (const l of this.low.get(key) || []) l.el.style.display = 'none';
            this.paintLine(line);
        };
        for (const other of this.map.data.getNeighbors(id)) if (this.hi.has(other)) { add(id, id, other); add(other, id, other); }
    }

    paintLine(line) {
        const d = this.map.data, on = d.getRegion(line.a).owner !== d.getRegion(line.b).owner;
        if (on !== line.on) { line.on = on; line.el.classList.toggle('on', on); }
    }

    repaint() { for (const line of this.lines.values()) this.paintLine(line); }

    addAmbient(id) {
        const g0 = this.ambient.get(id);
        if (g0) { g0.style.display = ''; return; }
        const info = MapDetail.store.get(id);
        const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
        g.setAttribute('class', 'terrain');
        if (info.u) this.path('t-urban', info.u, g);
        if (info.w) this.path('t-river', info.w, g);
        if (info.l) this.path('t-lake', info.l, g);
        if (info.m) this.path('t-road', info.m, g);
        this.map.terrainLayer.appendChild(g);
        this.ambient.set(id, g);
    }

    // За краем экрана: прячем, а самые давние — убираем совсем.
    trim(visible) {
        for (const [id, g] of this.ambient) {
            if (visible.has(id)) continue;
            if (this.ambient.size > MapDetail.AMBIENT_MAX) { g.remove(); this.ambient.delete(id); } else g.style.display = 'none';
        }
    }

    // --- выбранная область ---------------------------------------------
    show(id) {
        if (this.shown === id) return;
        this.hide();
        this.shown = id;
        MapDetail.need([id], () => { if (this.shown === id && MapDetail.store.has(id)) this.open(id); });
    }

    hide() {
        this.shown = null;
        for (const c of this.focused || []) c.classList.remove('focused');
        this.focused = [];
        cancelAnimationFrame(this.frame);
        const old = [this.group, this.frameGroup].filter(Boolean);
        this.group = this.frameGroup = null;
        this.towns = [];
        for (const g of old) g.classList.add('leaving');
        if (old.length) setTimeout(() => { for (const g of old) g.remove(); }, 260);
    }

    // Рамка выбранной области: лежит выше дорог и государственных границ,
    // чтобы граница всегда читалась первой.
    addFrame(d) {
        const g = this.frameGroup = document.createElementNS('http://www.w3.org/2000/svg', 'g');
        g.setAttribute('class', 'region-frame');
        for (const cls of ['f-casing', 'f-line']) this.path(cls, d, g).setAttribute('pathLength', '1');
        this.map.frameLayer.appendChild(g);
        return g;
    }

    // контур области сменился на точный или обычный — рамка следом
    reshape(d) {
        if (this.frameGroup) for (const p of this.frameGroup.querySelectorAll('.f-casing, .f-line')) p.setAttribute('d', d);
    }

    open(id) {
        const ns = 'http://www.w3.org/2000/svg', info = MapDetail.store.get(id), region = this.map.data.getRegion(id);
        const g = this.group = document.createElementNS(ns, 'g');
        g.setAttribute('class', 'region-detail');
        const body = document.createElementNS(ns, 'g');
        g.appendChild(body);
        const layer = (cls, d) => d && this.path(cls, d, body);
        layer('d-urban', info.u);
        layer('d-river', info.w);
        layer('d-lake', info.l);
        layer('d-rail', info.t);
        layer('d-rail ties', info.t);
        layer('d-road', info.s);
        layer('d-main', info.m);
        this.map.detailLayer.appendChild(g);

        this.focused = this.map.cityItems.filter(c => c.inShown === id).map(c => c.cull.el);
        for (const c of this.focused) c.classList.add('focused');
        const known = CitiesDB.filter(c => c.regionId === id);
        const main = known.find(c => c.name === region.name) || known.find(c => c.isCapital) || known[0];
        const from = main ? { x: main.x, y: main.y } : { x: region.lx, y: region.ly };
        const box = RegionsDB[id];
        const wide = box.bw > 200;      // Чукотка: по обе стороны линии перемены дат
        const reach = wide ? box.lr * 6 : Math.max(...[[box.bx, box.by], [box.bx + box.bw, box.by], [box.bx, box.by + box.bh], [box.bx + box.bw, box.by + box.bh]].map(([x, y]) => Math.hypot(x - from.x, y - from.y)));
        const calm = !MapDetail.animated();
        // рамка, а в той же группе над ней — посёлки и аэропорты с подписями
        const frame = this.addFrame(this.hi.has(id) ? info.p : box.path);

        for (const [x, y, name] of info.a || []) {
            const mark = this.mark('airport', x, y, frame, '<circle r="7"/><text y="0.5">✈</text>');
            if (name) mark.insertAdjacentHTML('afterbegin', `<title>${name}</title>`);
            this.towns.push({ kind: 'airport', x, y, mark, el: mark });
        }
        // посёлки, которых нет на обычной карте
        const near = (x, y, name) => known.some(c => c.name === name || Math.hypot(c.x - x, c.y - y) < 0.06);
        for (const [name, x, y, population] of info.c || []) {
            if (near(x, y, name)) continue;
            const mark = this.mark('town', x, y, frame, '<circle r="2.2"/>');
            const label = document.createElementNS(ns, 'text');
            label.setAttribute('class', 'city-label town-label right crowded');
            label.textContent = name;
            mark.parentNode.appendChild(label);
            this.towns.push({ kind: 'town', cull: { vis: true, el: mark.parentNode }, label, mark, x, y, text: name, tier: 3, size: 10, priority: population });
        }
        if (!calm) for (const t of this.towns) t.mark.style.animationDelay = `${Math.round(120 + 700 * Math.min(1, Math.hypot(t.x - from.x, t.y - from.y) / reach))}ms`;
        this.map.scheduleDeclutter();
        if (calm) return;

        // контур пробегает по границе, круг раскрывает содержимое от главного города
        frame.classList.add('running');
        const clip = document.createElementNS(ns, 'clipPath');
        clip.id = `reveal-${id}`;
        const hole = document.createElementNS(ns, 'circle');
        clip.appendChild(hole);
        g.appendChild(clip);
        body.setAttribute('clip-path', `url(#${clip.id})`);
        const wave = document.createElementNS(ns, 'circle');
        wave.setAttribute('class', 'd-wave');
        g.appendChild(wave);
        for (const c of [hole, wave]) { c.setAttribute('cx', from.x); c.setAttribute('cy', from.y); c.setAttribute('r', 0); }
        const t0 = performance.now(), ms = 950;
        const step = now => {
            const t = Math.min(1, Math.max(0, now - t0) / ms), e = t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2;
            const r = (reach * e).toFixed(3);
            hole.setAttribute('r', r);
            wave.setAttribute('r', r);
            wave.style.opacity = (0.75 * (1 - t)).toFixed(3);
            if (t < 1) { this.frame = requestAnimationFrame(step); return; }
            body.removeAttribute('clip-path');
            clip.remove();
            wave.remove();
            frame.classList.remove('running');
        };
        this.frame = requestAnimationFrame(step);
    }

    // значок постоянного размера: внешний <g> — место, внутренний — масштаб и анимация
    mark(cls, x, y, parent, html) {
        const ns = 'http://www.w3.org/2000/svg';
        const at = document.createElementNS(ns, 'g');
        at.setAttribute('transform', `translate(${x},${y})`);
        const inner = document.createElementNS(ns, 'g');
        inner.setAttribute('class', `badge-inner`);
        inner.innerHTML = `<g class="d-mark ${cls}">${html}</g>`;
        at.appendChild(inner);
        parent.appendChild(at);
        return inner.firstChild;
    }

    static animated() {
        return typeof Replay === 'undefined' || Replay.enabled();
    }
}
