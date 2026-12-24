// =====================================================================
// КАРТА: отрисовка областей, камера, подписи, маркеры
//
// Вся геометрия приходит из RegionsDB (готовые path и центры cx/cy),
// поэтому getBBox не вызывается ни разу — нет принудительных пересчётов
// раскладки и рывков при перерисовке.
// =====================================================================
class MapEngine {
    constructor(gameData, onRegionClick) {
        this.container = document.getElementById('map-container');
        this.svg = document.getElementById('world-map');
        this.data = gameData;
        this.onRegionClick = onRegionClick;

        // Камера задаётся через viewBox, а не CSS-трансформом: iOS Safari
        // растрирует трансформированный слой один раз и потом растягивает
        // битмап, из-за чего карта на телефоне выглядит размытой.
        this.scale = 3;          // во сколько раз ближе, чем «весь мир на экране»
        this.camX = 0;           // левый верхний угол видимой области, единицы карты
        this.camY = 0;
        this.isDragging = false;
        this.wasDragging = false;
        // Ступени детализации задаются шириной обзора в единицах карты, а не
        // кратностью зума: одна и та же кратность на телефоне показывает втрое
        // больше карты, чем на десктопе, поэтому по кратности пороги «плывут».
        // Для справки: Украина ~28 единиц в ширину, Германия ~13, Молдова ~4.
        // Подписи и игровое взаимодействие разведены: названия стран уступают
        // место названиям областей рано, но клик по области и маркеры войск
        // работают с гораздо более дальнего плана.
        this.countryLabelView = 30;  // шире этого — подписи стран
        this.cityLabelView = 13;     // уже этого — подписи городов
        this.interactiveView = 55;   // уже этого — клик выбирает область, а не страну
        this.minView = 3.5;        // предел приближения (вблизи — подробный слой, MapDetail.js)
        this.maxView = 900;        // предел отдаления (мир ~833 единицы)

        this.paths = new Map();       // regionId -> <path>
        this.selection = new Set();
        this.regionLabels = [];
        this.countryLabels = [];
        // Что можно не рисовать, когда оно за краем экрана
        this.cullRegions = [];
        this.cullLabels = [];
        this.cullCities = [];
        this.cullBadges = [];
        this.cullSeas = [];
        // значки и подписи постоянного размера — для разбора наложений
        this.seaLabels = [];
        this.portMarks = [];
        this.fleetMarks = [];
        this.straitMarks = [];
        this.badges = [];

        this.buildLayers();
        this.detail = typeof MapDetail === 'undefined' ? null : new MapDetail(this);
        this.initEvents();
        this.centerOnPlayer();
        this.refreshColors();
        this.createRegionLabels();
        this.createCountryLabels();
        this.drawCities();
        this.drawArmyMarkers();
        this.drawOrders();
        this.updateLOD();
        document.addEventListener('ordersChanged', () => this.drawOrders());
    }

    // Сколько единиц карты укладывается по ширине экрана.
    get viewWidth() {
        if (!this.rect) return 1200;
        return this.rect.width / this.pxPerUnit;
    }

    get isRegionalZoom() { return this.viewWidth <= this.interactiveView; }

    // Ступень подписей: страны -> области -> города.
    get detailLevel() {
        const w = this.viewWidth;
        if (w > this.countryLabelView) return 0;
        // на широком экране город виден крупно и при большом обзоре
        return w > this.cityLabelView && this.pxPerUnit < 40 ? 1 : 2;
    }

    // --- построение слоёв -------------------------------------------
    buildLayers() {
        this.svg.innerHTML = '';
        const g = tag => {
            const el = document.createElementNS('http://www.w3.org/2000/svg', 'g');
            el.setAttribute('id', tag);
            this.svg.appendChild(el);
            return el;
        };
        // море — под сушей: суша прячет стыки клеток у берега, видна только вода
        this.seaZoneLayer = g('layer-sea-zones');
        this.regionLayer = g('layer-regions');
        this.waterLayer = g('layer-water');       // крупные реки и озёра
        this.terrainLayer = g('layer-terrain');   // подробности видимых областей
        this.detailLayer = g('layer-detail');     // выбранная область: дороги, застройка
        this.borderLayer = g('layer-borders');
        this.frameLayer = g('layer-frame');       // рамка выбранной области — поверх дорог и границ
        this.falloutLayer = g('layer-fallout');   // штриховка заражённых областей
        this.cityLayer = g('layer-cities');
        this.regionLabelLayer = g('layer-region-labels');
        this.labelLayer = g('layer-labels');
        this.orderLayer = g('layer-orders');
        this.seaLayer = g('layer-seas');
        this.portLayer = g('layer-ports');
        this.armyLayer = g('layer-armies');
        this.fleetLayer = g('layer-fleets');
        this.straitLayer = g('layer-straits');
        g('layer-replay');                         // показ хода (Replay.js)
        this.seaZones = new Map();
        this.fleetTargets = null;

        // Наконечники стрел приказов. markerUnits=strokeWidth — наконечник
        // масштабируется вместе с линией, толщина которой постоянна на экране.
        const defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
        defs.innerHTML = [['attack', '#ff3b2f'], ['move', '#eceef1'], ['sea', '#7fc4ff']].map(([kind, color]) =>
            `<marker id="arrow-${kind}" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="3.2" markerHeight="3.2" orient="auto" markerUnits="strokeWidth">`
            + `<path d="M0,0 L10,5 L0,10 z" fill="${color}"/></marker>`).join('')
            // косая штриховка заражения; шаг держим постоянным на экране (setStrokeScale)
            + '<pattern id="fallout-hatch" patternUnits="userSpaceOnUse" width="1" height="1" patternTransform="rotate(45)">'
            + '<rect class="hatch-line" x="0" y="0" width="0.35" height="1"/></pattern>';
        this.svg.insertBefore(defs, this.svg.firstChild);
        this.changed = [];

        const fragment = document.createDocumentFragment();
        for (const id of Object.keys(RegionsDB)) {
            const region = this.data.getRegion(id);
            if (!region) continue;
            const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
            path.setAttribute('d', RegionsDB[id].path);
            path.setAttribute('class', 'region');
            path.dataset.region = id;
            fragment.appendChild(path);
            this.paths.set(id, path);
            const info = RegionsDB[id];
            this.cullRegions.push({ id, el: path, x: info.bx, y: info.by, w: info.bw, h: info.bh, vis: true });
        }
        this.regionLayer.appendChild(fragment);
        this.drawWater();

        // Границы государств: общий участок соседних областей виден, когда
        // у них разные хозяева (refreshColors). Заливка стран без обводки
        // иначе сливается на общем плане.
        this.borders = [];
        if (typeof BordersDB !== 'undefined') {
            const lines = document.createDocumentFragment();
            for (const [a, b, d] of BordersDB) {
                if (!this.paths.has(a) || !this.paths.has(b)) continue;
                const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
                path.setAttribute('d', d);
                lines.appendChild(path);
                this.borders.push({ el: path, a, b, on: false });
            }
            this.borderLayer.appendChild(lines);
        }
    }

    drawWater() {
        this.cullWater = [];
        if (typeof WaterDB === 'undefined') return;
        for (const [kind, rows] of [['w-river', WaterDB.rivers], ['w-lake', WaterDB.lakes]]) for (const [x, y, w, h, d] of rows) {
            const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
            path.setAttribute('class', kind);
            path.setAttribute('d', d);
            this.waterLayer.appendChild(path);
            this.cullWater.push({ el: path, x, y, w, h, vis: true });
        }
    }

    // --- выделение ---------------------------------------------------
    // keep — область, которую сейчас выделят снова: её подробности не закрываем
    clearSelection(keep = null) {
        if (this.detail && this.detail.shown !== keep) this.detail.hide();
        if (this.selectedSea) { this.seaZones.get(this.selectedSea)?.classList.remove('selected'); this.selectedSea = null; }
        for (const id of this.selection) {
            const path = this.paths.get(id);
            if (path) path.classList.remove('selected-region', 'selected-country');
        }
        this.selection.clear();
    }

    selectRegion(regionId) {
        this.clearSelection(regionId);
        const path = this.paths.get(regionId);
        if (!path) return;
        path.classList.add('selected-region');
        if (this.detail) this.detail.show(regionId);
        this.selection.add(regionId);
    }

    selectSea(zone) {
        this.clearSelection();
        const path = this.seaZones.get(zone);
        if (!path) return;
        path.classList.add('selected');
        this.selectedSea = zone;
    }

    selectCountry(countryId) {
        this.clearSelection();
        for (const region of this.data.getCountryRegions(countryId)) {
            const path = this.paths.get(region.id);
            if (!path) continue;
            path.classList.add('selected-country');
            this.selection.add(region.id);
        }
    }

    updateLOD() {
        this.svg.classList.toggle('regional-view', this.isRegionalZoom);
        this.svg.classList.toggle('global-view', !this.isRegionalZoom);
        this.applyDetail();
        this.clearHover();
    }

    applyDetail() {
        const level = this.detailLevel;
        if (this.lastDetail === level) return;
        // подписи новой ступени не выскакивают, а проступают: гасим слой целиком —
        // отдельная анимация у тысяч надписей вдвое замедляла зум
        if (this.lastDetail !== undefined && MapDetail.animated()) {
            const layers = level === 0 ? [this.labelLayer] : this.lastDetail === 0 ? [this.regionLabelLayer, this.cityLayer] : [];
            for (const layer of layers) if (layer.animate) layer.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: 'ease-out' });
        }
        this.lastDetail = level;
        this.svg.classList.remove('lod-0', 'lod-1', 'lod-2');
        this.svg.classList.add('lod-' + level);
    }

    clearHover() {
        if (!this.hovered) return;
        for (const path of this.hovered) path.classList.remove('country-hover');
        this.hovered = null;
    }

    // --- раскраска ----------------------------------------------------
    refreshColors() {
        const player = this.data.playerCountry;
        const enemies = new Set(this.data.enemiesOf(player));
        const targets = new Set(this.data.visibleOperations ? this.data.visibleOperations().map(o => o.target) : []);
        for (const [id, path] of this.paths) {
            const region = this.data.getRegion(id);
            if (!region) continue;
            const country = this.data.getCountry(region.owner);
            if (!country) continue;
            if (path.dataset.country !== region.owner) {
                path.dataset.country = region.owner;
                path.style.fill = country.color;
                path.style.stroke = country.color;
            }
            // территория противника обведена красным — фронт видно сразу
            path.classList.toggle('enemy', enemies.has(region.owner));
            path.classList.toggle('own', region.owner === player);
            path.classList.toggle('revolt', !!(this.data.revolts && this.data.revolts[id]));
            path.classList.toggle('operation', targets.has(id));
            path.classList.toggle('fallout', Nuclear.fallout(this.data, id));
        }
        this.drawFallout();
        for (const line of this.borders || []) {
            const on = this.data.getRegion(line.a).owner !== this.data.getRegion(line.b).owner;
            if (on !== line.on) { line.on = on; line.el.classList.toggle('on', on); }
        }
        if (this.detail) this.detail.repaint();
        this.drawArmyMarkers();
    }

    // --- камера --------------------------------------------------------
    // Одна единица карты = pxPerUnit экранных пикселей.
    measure() {
        const rect = this.container.getBoundingClientRect();
        this.rect = rect;
        this.baseScale = Math.min(rect.width / 1200, rect.height / 800) || 1;
        return rect;
    }

    get pxPerUnit() { return this.baseScale * this.scale; }

    clientToMap(clientX, clientY) {
        const k = this.pxPerUnit;
        return {
            x: this.camX + (clientX - this.rect.left) / k,
            y: this.camY + (clientY - this.rect.top) / k,
        };
    }

    centerOnPlayer(animated = false) {
        this.measure();
        const regions = this.data.getCountryRegions(this.data.playerCountry);
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (const region of regions) {
            const bounds = RegionsDB[region.id];
            minX = Math.min(minX, bounds.bx); maxX = Math.max(maxX, bounds.bx + bounds.bw);
            minY = Math.min(minY, bounds.by); maxY = Math.max(maxY, bounds.by + bounds.bh);
        }
        if (minX === Infinity) { minX = 560; minY = 200; maxX = 640; maxY = 260; }

        // Страна должна занять примерно 80% экрана по узкой стороне.
        const spanX = Math.max(maxX - minX, 4);
        const spanY = Math.max(maxY - minY, 4);
        const aspect = this.rect.height / this.rect.width;
        const wantView = Math.max(spanX / 0.8, (spanY / 0.8) / aspect);
        const view = Math.min(Math.max(wantView, this.minView), this.maxView);
        const scale = this.rect.width / (view * this.baseScale);
        const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
        if (animated) {
            const safe = this.safeRect();
            this.animateTo({ x: cx, y: cy }, { x: (safe.left + safe.right) / 2, y: (safe.top + safe.bottom) / 2 }, scale);
        } else {
            this.scale = scale;
            this.centerOn(cx, cy);
        }
    }

    // Часть экрана, не закрытая панелями: верхней полосой, нижней навигацией
    // на телефоне и открытой карточкой (шторкой снизу или колонкой слева).
    focusRegion(id) {
        const region = this.data.getRegion(id), bounds = RegionsDB[id];
        if (!region || !bounds) return;
        this.measure();
        this.flyTo({ x: region.lx, y: region.ly }, this.regionScale(id), 520);
    }

    // Масштаб, при котором область занимает большую часть свободного места.
    regionScale(id) {
        const b = RegionsDB[id], safe = this.safeRect();
        // архипелаги и Чукотка растянуты рамкой — берём размер по вписанному кругу
        const w = Math.min(b.bw, b.lr * 9), h = Math.min(b.bh, b.lr * 9);
        const k = Math.min((safe.right - safe.left) / (w * 1.25), (safe.bottom - safe.top) / (h * 1.2));
        const floor = this.rect.width / (this.interactiveView * 0.9);
        return this.clampScale(Math.max(k, floor) / this.baseScale);
    }

    // Выбрали область: если она на экране мелкая — подлетаем, а куда
    // вернуться, запоминаем (leaveRegion). Крупную просто доводим до центра.
    presentRegion(id) {
        const region = this.data.getRegion(id);
        this.measure();
        const scale = this.regionScale(id);
        if (this.scale > scale * 0.5) { this.ensureVisible(region.lx, region.ly); return; }
        if (!this.before) this.before = this.view();
        this.touched = false;
        this.flyTo({ x: region.lx, y: region.ly }, scale, 620);
    }

    view() {
        const k = this.pxPerUnit;
        return { x: this.camX + this.rect.width / (2 * k), y: this.camY + this.rect.height / (2 * k), scale: this.scale };
    }

    // Карточку закрыли: если карту с тех пор не двигали — назад, к прежнему виду.
    leaveRegion() {
        const back = this.before;
        this.before = null;
        if (!back || this.touched) return;
        this.animateTo({ x: back.x, y: back.y }, { x: this.rect.left + this.rect.width / 2, y: this.rect.top + this.rect.height / 2 }, back.scale, 520);
    }

    // Область и цели приказа — все на экране (далёкие, за океаном, не в счёт).
    frameTargets(fromId, ids) {
        this.measure();
        const from = this.data.getRegion(fromId), at = RegionsDB;
        const near = ids.filter(id => Math.hypot(at[id].lx - from.lx, at[id].ly - from.ly) < 45);
        const list = [fromId, ...near].map(id => at[id]), size = r => Math.min(r.lr * 1.3, 12);
        const x1 = Math.min(...list.map(r => r.lx - size(r))), x2 = Math.max(...list.map(r => r.lx + size(r)));
        const y1 = Math.min(...list.map(r => r.ly - size(r))), y2 = Math.max(...list.map(r => r.ly + size(r)));
        const safe = this.safeRect(), a = this.screenOf(x1, y1), b = this.screenOf(x2, y2);
        if (a.x > safe.left && a.y > safe.top + 40 && b.x < safe.right && b.y < safe.bottom) return;
        const k = Math.min((safe.right - safe.left) / ((x2 - x1) * 1.12), (safe.bottom - safe.top - 60) / ((y2 - y1) * 1.12));
        this.flyTo({ x: (x1 + x2) / 2, y: (y1 + y2) / 2 }, this.clampScale(Math.max(Math.min(k / this.baseScale, this.scale), this.rect.width / (this.interactiveView * 0.95 * this.baseScale))), 480);
    }

    // Несколько морей на экране: откуда идёт эскадра и куда может дойти.
    focusSeas(ids) {
        const pts = [...ids].map(id => SeasDB.zones[id]).filter(Boolean);
        if (!pts.length) return;
        const xs = pts.map(z => z.x), ys = pts.map(z => z.y);
        const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
        // через линию перемены дат центры разбегаются на весь мир — тогда только к исходному морю
        if (maxX - minX > 300) { this.flyTo({ x: pts[0].x, y: pts[0].y }, this.scale); return; }
        this.measure();
        const width = Math.max((maxX - minX) * 1.6, (maxY - minY) * 1.8 * this.rect.width / this.rect.height, this.minView * 2);
        const scale = this.clampScale(this.rect.width / (Math.min(width, this.interactiveView * 0.9) * this.baseScale));
        this.flyTo({ x: (minX + maxX) / 2, y: (minY + maxY) / 2 }, scale);
    }

    // Вся страна на экране, но не дальше уровня, где кликаются области.
    focusCountry(countryId) {
        const regions = this.data.getCountryRegions(countryId);
        if (!regions.length) return;
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (const region of regions) {
            const b = RegionsDB[region.id];
            minX = Math.min(minX, b.bx); minY = Math.min(minY, b.by);
            maxX = Math.max(maxX, b.bx + b.bw); maxY = Math.max(maxY, b.by + b.bh);
        }
        this.measure();
        const w = maxX - minX, h = maxY - minY;
        const width = Math.max(w * 1.15, h * 1.15 * this.rect.width / this.rect.height, this.minView * 2);
        const scale = this.clampScale(this.rect.width / (Math.min(width, this.interactiveView * 0.9) * this.baseScale));
        const capital = this.data.getRegion(this.data.countries[countryId].capital);
        // Страна не влезла — центрируем на столице, иначе на середине страны.
        const target = width > this.interactiveView * 0.9 && capital ? { x: capital.lx, y: capital.ly } : { x: minX + w / 2, y: minY + h / 2 };
        this.flyTo(target, scale);
    }

    // Перелёт к точке: она встаёт в центр видимой части экрана.
    flyTo(point, scale, ms = 420) {
        const safe = this.safeRect();
        this.animateTo(point, { x: (safe.left + safe.right) / 2, y: (safe.top + safe.bottom) / 2 }, scale, ms);
    }

    safeRect() {
        const w = window.innerWidth, h = window.innerHeight;
        const topBar = document.getElementById('top-bar');
        const top = topBar ? topBar.getBoundingClientRect().bottom : 0;
        let bottom = h, left = 0;
        const nav = document.getElementById('action-bar');
        if (nav) {
            const r = nav.getBoundingClientRect();
            if (r.top > h / 2) bottom = r.top;
        }
        if (document.body.classList.contains('sheet-open')) {
            if (w <= 768) bottom -= h * 0.58;
            else left = 340;
        }
        return { left, top, right: w, bottom: Math.max(top + 80, bottom) };
    }

    screenOf(x, y) {
        const k = this.pxPerUnit;
        return { x: (x - this.camX) * k + this.rect.left, y: (y - this.camY) * k + this.rect.top };
    }

    // Если точка карты спрятана под панелью — плавно выводим её в видимую часть.
    ensureVisible(x, y) {
        // Идёт перелёт (например, приближение двойным касанием) — не сбиваем его.
        if (this.animating) return;
        this.measure();
        const safe = this.safeRect();
        const p = this.screenOf(x, y);
        const margin = 30;
        if (p.x > safe.left + margin && p.x < safe.right - margin && p.y > safe.top + margin && p.y < safe.bottom - margin) return;
        this.animateTo({ x, y }, { x: (safe.left + safe.right) / 2, y: (safe.top + safe.bottom) / 2 }, this.scale);
    }

    zoomBy(factor) {
        this.measure();
        const safe = this.safeRect();
        const pivot = { x: (safe.left + safe.right) / 2, y: (safe.top + safe.bottom) / 2 };
        const anchor = this.clientToMap(pivot.x, pivot.y);
        // нажали несколько раз подряд — шаги складываются, а не теряются
        const from = this.animating && this.zoomGoal ? this.zoomGoal : this.scale;
        this.touched = true;
        this.animateTo(anchor, pivot, this.clampScale(from * factor), 320);
        this.zoomGoal = this.clampScale(from * factor);
    }

    clampScale(scale) {
        const minScale = this.rect.width / (this.maxView * this.baseScale);
        const maxScale = this.rect.width / (this.minView * this.baseScale);
        return Math.min(Math.max(scale, minScale), maxScale);
    }

    // Плавный перелёт: точка карты `point` едет к экранной точке `screen`,
    // масштаб меняется геометрически — так движение выглядит равномерным.
    animateTo(point, screen, targetScale, ms = 280) {
        cancelAnimationFrame(this.animFrame);
        cancelAnimationFrame(this.inertiaFrame);
        this.animating = true;
        this.zoomGoal = null;
        const from = this.screenOf(point.x, point.y);
        // Далеко — летим дугой: сначала отдаляясь, потом снижаясь у цели.
        const flight = Math.hypot(from.x - screen.x, from.y - screen.y) > Math.max(this.rect.width, this.rect.height) * 1.1
            ? this.flightPath(point, screen, targetScale) : null;
        if (flight) ms = Math.min(1500, Math.max(ms, 260 * flight.length));
        const s0 = this.scale, s1 = targetScale;
        const wasRegional = this.isRegionalZoom;
        const t0 = performance.now();
        const step = now => {
            const t = Math.min(1, (now - t0) / ms);
            const e = 1 - Math.pow(1 - t, 3);
            if (flight) {
                const at = flight.at(t < 0.5 ? 4 * t * t * t : 1 - Math.pow(2 - 2 * t, 3) / 2);
                this.scale = at.scale;
                const k = this.pxPerUnit;
                this.camX = at.x - (screen.x - this.rect.left) / k;
                this.camY = at.y - (screen.y - this.rect.top) / k;
            } else {
                this.scale = s0 * Math.pow(s1 / s0, e);
                const k = this.pxPerUnit;
                const sx = from.x + (screen.x - from.x) * e;
                const sy = from.y + (screen.y - from.y) * e;
                this.camX = point.x - (sx - this.rect.left) / k;
                this.camY = point.y - (sy - this.rect.top) / k;
            }
            this.applyCamera();
            this.applyDetail();
            this.scheduleLabelUpdate();
            if (t < 1) { this.animFrame = requestAnimationFrame(step); return; }
            this.animating = false;
            if (wasRegional !== this.isRegionalZoom) {
                this.updateLOD();
                document.dispatchEvent(new CustomEvent('zoomLevelChanged', { detail: { isRegional: this.isRegionalZoom } }));
            }
        };
        this.animFrame = requestAnimationFrame(step);
    }

    // Путь камеры «отдалиться — перелететь — приблизиться» (van Wijk, Nuij):
    // по нему движение на экране кажется равномерным на любом расстоянии.
    flightPath(point, screen, targetScale) {
        const c = this.clientToMap(screen.x, screen.y), rho = 1.25, r2 = rho * rho;
        const w0 = this.rect.width / this.pxPerUnit, w1 = this.rect.width / (this.baseScale * targetScale);
        const u1 = Math.hypot(point.x - c.x, point.y - c.y);
        const b0 = (w1 * w1 - w0 * w0 + r2 * r2 * u1 * u1) / (2 * w0 * r2 * u1);
        const b1 = (w1 * w1 - w0 * w0 - r2 * r2 * u1 * u1) / (2 * w1 * r2 * u1);
        const ra = Math.log(Math.sqrt(b0 * b0 + 1) - b0), rb = Math.log(Math.sqrt(b1 * b1 + 1) - b1);
        const length = (rb - ra) / rho;
        if (!Number.isFinite(length) || length <= 0) return null;
        return { length, at: e => {
            if (e >= 1) return { x: point.x, y: point.y, scale: targetScale };
            const s = e * length;
            const u = Math.min(1, Math.max(0, w0 / (r2 * u1) * (Math.cosh(ra) * Math.tanh(rho * s + ra) - Math.sinh(ra))));
            const w = Math.min(w0 * Math.cosh(ra) / Math.cosh(rho * s + ra), this.maxView);
            return { x: c.x + (point.x - c.x) * u, y: c.y + (point.y - c.y) * u, scale: this.rect.width / (w * this.baseScale) };
        } };
    }

    centerOn(x, y) {
        const k = this.pxPerUnit;
        this.camX = x - this.rect.width / (2 * k);
        this.camY = y - this.rect.height / (2 * k);
        this.applyCamera();
    }

    applyCamera() {
        this.clampCamera();
        const k = this.pxPerUnit;
        const viewW = this.rect.width / k;
        const viewH = this.rect.height / k;
        this.svg.setAttribute('viewBox',
            `${this.camX.toFixed(3)} ${this.camY.toFixed(3)} ${viewW.toFixed(3)} ${viewH.toFixed(3)}`);
        // Толщина линий и подписи заданы в единицах карты — держим их
        // постоянными на экране: один экранный пиксель = 1/k единиц.
        // При простом сдвиге масштаб не меняется — и пересчитывать стили
        // тысяч подписей на каждом кадре незачем.
        // Смена --sw пересчитывает стили всех тысяч элементов карты — на
        // телефоне это главный тормоз зума. Во время движения меняем её, лишь
        // когда масштаб ушёл больше чем на 12% (линии и подписи чуть
        // «дышат»), а точное значение ставим, когда карта остановилась.
        if (k !== this.lastK) {
            const ratio = this.lastK ? k / this.lastK : 0;
            clearTimeout(this.strokeTimer);
            // вблизи видимых элементов мало — правим чаще, и ничего не «дышит»
            const limit = this.onScreen < 260 ? 1.04 : MapEngine.STROKE_STEP;
            if (!this.lastK || ratio > limit || ratio < 1 / limit) this.setStrokeScale(k);
            else this.strokeTimer = setTimeout(() => this.setStrokeScale(this.pxPerUnit), 140);
        }
        // отдалились — точные контуры только мешают скорости, не ждём остановки
        if (this.detail && this.detail.active && k < MapDetail.HI * 0.75) this.detail.release();
        this.cull();
        this.scheduleDeclutter();
    }

    setStrokeScale(k) {
        if (k === this.lastK) return;
        this.lastK = k;
        // мелко — дороги тоньше, трассы соседних областей не рисуем
        this.svg.classList.toggle('dense', k < 34);
        this.svg.classList.toggle('sparse', k < 22);
        this.svg.style.setProperty('--sw', (1 / k).toFixed(5) + 'px');
        this.svg.style.setProperty('--k', (1 / k).toFixed(5));
        // шаг штриховки — 7 экранных пикселей, линия — 2.5
        const hatch = this.svg.querySelector('#fallout-hatch');
        if (hatch) {
            const step = 7 / k;
            hatch.setAttribute('width', step.toFixed(4));
            hatch.setAttribute('height', step.toFixed(4));
            const line = hatch.firstChild;
            line.setAttribute('width', (2.5 / k).toFixed(4));
            line.setAttribute('height', step.toFixed(4));
        }
    }

    // Карту нельзя утащить за край: центр экрана остаётся над миром.
    clampCamera() {
        const k = this.pxPerUnit;
        const halfW = this.rect.width / (2 * k), halfH = this.rect.height / (2 * k);
        // Суша — от −180° до 180° по долготе, по широте — до Огненной Земли
        // (Антарктиды на карте нет). Край суши не отходит от края экрана
        // дальше трети экрана (под панелями тоже должно быть видно карту);
        // если весь мир меньше экрана — он посередине.
        const fit = (c, lo, hi, half) => {
            const a = lo + half * 0.7, b = hi - half * 0.7;
            return a > b ? (lo + hi) / 2 : Math.min(Math.max(c, a), b);
        };
        const cx = fit(this.camX + halfW, 184, 1016, halfW);
        const cy = fit(this.camY + halfH, 0, 540, halfH);
        this.camX = cx - halfW;
        this.camY = cy - halfH;
    }

    // Всё, что за краем экрана, из отрисовки убираем: при камере на viewBox
    // браузер каждый кадр рисует вектор заново, и лишняя геометрия стоит кадров.
    cull() {
        const k = this.pxPerUnit;
        const padX = (this.rect.width / k) * 0.15 + 2;
        const padY = (this.rect.height / k) * 0.15 + 2;
        const x1 = this.camX - padX, x2 = this.camX + this.rect.width / k + padX;
        const y1 = this.camY - padY, y2 = this.camY + this.rect.height / k + padY;

        let count = 0;
        for (const list of [this.cullRegions, this.cullLabels, this.cullCities, this.cullBadges, this.cullSeas, this.cullWater]) {
            for (const item of list) {
                const visible = item.x + item.w >= x1 && item.x <= x2
                             && item.y + item.h >= y1 && item.y <= y2;
                if (visible) count++;
                if (visible !== item.vis) {
                    item.vis = visible;
                    item.el.style.display = visible ? '' : 'none';
                }
            }
        }
        this.onScreen = count;
    }

    // Ставит масштаб так, чтобы точка карты `anchor` оказалась под экранной
    // точкой `screen`. На этом держатся колесо, щипок и все анимации.
    placeCamera(scale, anchor, screen) {
        const wasRegional = this.isRegionalZoom;
        this.scale = this.clampScale(scale);
        const k = this.pxPerUnit;
        this.camX = anchor.x - (screen.x - this.rect.left) / k;
        this.camY = anchor.y - (screen.y - this.rect.top) / k;
        this.applyCamera();
        this.applyDetail();
        this.scheduleLabelUpdate();
        if (wasRegional !== this.isRegionalZoom) {
            this.updateLOD();
            document.dispatchEvent(new CustomEvent('zoomLevelChanged', { detail: { isRegional: this.isRegionalZoom } }));
        }
    }

    // Меняем масштаб, удерживая точку под курсором на месте.
    zoomAt(newScale, pivotX, pivotY) {
        this.stopMotion();
        if (this.clampScale(newScale) === this.scale) return;
        this.placeCamera(newScale, this.clientToMap(pivotX, pivotY), { x: pivotX, y: pivotY });
    }

    // Любое касание останавливает перелёт, инерцию и плавный зум колесом.
    stopMotion() {
        this.animating = false;
        cancelAnimationFrame(this.animFrame);
        cancelAnimationFrame(this.inertiaFrame);
        cancelAnimationFrame(this.wheelFrame);
        this.wheelTarget = null;
    }

    // --- события -------------------------------------------------------
    initEvents() {
        // Один слушатель на весь слой вместо тысячи: клики приходят
        // всплытием, поэтому добавление и удаление областей ничего не ломает.
        this.regionLayer.addEventListener('click', e => {
            if (this.wasDragging) return;
            const path = e.target.closest('.region');
            if (!path || path.classList.contains('dimmed')) return;
            this.onRegionClick(path.dataset.region);
        });

        // море: выбор цели похода или окно «Флот» на этом море
        this.seaZoneLayer.addEventListener('click', e => {
            if (this.wasDragging) return;
            const zone = e.target.closest('.sea-zone');
            if (!zone) return;
            e.stopPropagation();
            const id = zone.dataset.zone;
            if (this.fleetTargets) {
                if (this.fleetTargets.has(id)) document.dispatchEvent(new CustomEvent('fleetTarget', { detail: id }));
                return;
            }
            document.dispatchEvent(new CustomEvent('seaClick', { detail: id }));
        });

        // значок флота — окно «Флот» на этом море (при выборе цели — как море)
        this.fleetLayer.addEventListener('click', e => {
            if (this.wasDragging) return;
            const mark = e.target.closest('.fleet-mark');
            if (!mark) return;
            e.stopPropagation();
            if (this.fleetTargets) {
                if (this.fleetTargets.has(mark.dataset.zone)) document.dispatchEvent(new CustomEvent('fleetTarget', { detail: mark.dataset.zone }));
                return;
            }
            document.dispatchEvent(new CustomEvent('fleetClick', { detail: mark.dataset.zone }));
        });

        // значок порта — карточка его области
        this.portLayer.addEventListener('click', e => {
            if (this.wasDragging) return;
            const mark = e.target.closest('.port-mark');
            if (!mark) return;
            e.stopPropagation();
            this.onRegionClick(mark.dataset.region);
        });

        // значок пролива — открыть окно проливов на нём
        this.straitLayer.addEventListener('click', e => {
            if (this.wasDragging) return;
            const mark = e.target.closest('.strait-mark');
            if (!mark) return;
            e.stopPropagation();
            document.dispatchEvent(new CustomEvent('straitClick', { detail: mark.dataset.strait }));
        });

        this.regionLayer.addEventListener('mouseover', e => {
            if (this.isRegionalZoom || this.isDragging) return;
            const path = e.target.closest('.region');
            if (!path) return;
            const cc = path.dataset.country;
            if (this.hoveredCountry === cc) return;
            this.clearHover();
            this.hoveredCountry = cc;
            this.hovered = [];
            for (const region of this.data.getCountryRegions(cc)) {
                const el = this.paths.get(region.id);
                if (el) { el.classList.add('country-hover'); this.hovered.push(el); }
            }
        });
        this.regionLayer.addEventListener('mouseleave', () => {
            this.hoveredCountry = null;
            this.clearHover();
        });

        this.svg.addEventListener('click', e => {
            if (this.wasDragging) return;
            if (e.target === this.svg) {
                this.clearSelection();
                document.dispatchEvent(new Event('mapBackground'));
            }
        });

        // Колесо: не прыжками, а плавно догоняем целевой масштаб. Щипок на
        // тачпаде приходит как wheel с ctrlKey — он и так плавный.
        this.container.addEventListener('wheel', e => {
            e.preventDefault();
            this.touched = true;
            this.measure();
            const delta = e.deltaY * (e.deltaMode === 1 ? 16 : 1);
            if (e.ctrlKey) { this.zoomAt(this.scale * Math.exp(-delta * 0.01), e.clientX, e.clientY); return; }
            cancelAnimationFrame(this.animFrame);
            cancelAnimationFrame(this.inertiaFrame);
            this.wheelTarget = this.clampScale((this.wheelTarget || this.scale) * Math.exp(-delta * 0.0018));
            this.wheelPivot = { x: e.clientX, y: e.clientY };
            if (!this.wheelFrame) this.wheelFrame = requestAnimationFrame(() => this.wheelStep());
        }, { passive: false });

        this.container.addEventListener('dblclick', e => {
            e.preventDefault();
            this.zoomToward(e.clientX, e.clientY, 2);
        });

        // Указатели покрывают мышь, тач и перо одним кодом.
        this.pointers = new Map();
        this.container.addEventListener('pointerdown', e => {
            if (e.pointerType === 'mouse' && e.button !== 0) return;
            // Первый палец нового касания: всё, что помнили раньше, —
            // «застрявшие» указатели (iOS не присылает отпускание, если
            // свернуть приложение посреди жеста). Иначе один палец
            // щипает вместе с призраком и карта уменьшается вместо сдвига.
            if (e.isPrimary) this.resetPointers();
            else if (this.pointers.size >= 2) return;   // третий палец не участвует
            this.stopMotion();
            this.measure();
            this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, type: e.pointerType });
            if (this.pointers.size === 1) {
                this.startDrag(e.clientX, e.clientY);
                this.wasDragging = false;
                this.tapStart = { x: e.clientX, y: e.clientY, t: performance.now() };
            } else if (this.pointers.size === 2) {
                // Второй палец — щипок. Захватываем оба указателя, чтобы
                // жест не потерялся, если палец уйдёт на панель.
                this.isDragging = false;
                this.wasDragging = true;
                this.touched = true;
                for (const id of this.pointers.keys()) {
                    try { this.container.setPointerCapture(id); } catch (err) { /* указатель уже отпущен */ }
                }
                const p = this.pinchState();
                this.pinch = { dist: p.dist, scale: this.scale, anchor: this.clientToMap(p.x, p.y) };
            }
        });

        this.container.addEventListener('pointermove', e => {
            const pointer = this.pointers.get(e.pointerId);
            if (!pointer) return;
            pointer.x = e.clientX;
            pointer.y = e.clientY;

            if (this.pointers.size >= 2 && this.pinch) {
                // Масштаб — по расстоянию между пальцами, сдвиг — по их
                // середине: карта ведёт себя как фото в галерее.
                const now = this.pinchState();
                if (now.dist > 0 && this.pinch.dist > 0) {
                    this.placeCamera(this.pinch.scale * (now.dist / this.pinch.dist), this.pinch.anchor, now);
                    const log = this.pinch.log = this.pinch.log || [];
                    log.push({ t: performance.now(), s: this.scale, x: now.x, y: now.y });
                    while (log.length > 2 && log[log.length - 1].t - log[0].t > 90) log.shift();
                }
                return;
            }
            if (!this.isDragging) return;
            // У пальца дрожь больше, чем у мыши: малый сдвиг — ещё касание.
            const threshold = e.pointerType === 'mouse' ? 4 : 9;
            if (!this.wasDragging && Math.hypot(e.clientX - this.downX, e.clientY - this.downY) > threshold) {
                this.wasDragging = true;
                this.touched = true;
                if (!this.container.hasPointerCapture(e.pointerId)) this.container.setPointerCapture(e.pointerId);
            }
            if (!this.wasDragging) return;
            const k = this.pxPerUnit;
            this.camX = this.dragCamX - (e.clientX - this.downX) / k;
            this.camY = this.dragCamY - (e.clientY - this.downY) / k;
            this.applyCamera();
            const t = performance.now();
            this.samples.push({ x: e.clientX, y: e.clientY, t });
            while (this.samples.length > 2 && t - this.samples[0].t > 100) this.samples.shift();
        });

        const release = e => {
            const pointer = this.pointers.get(e.pointerId);
            if (!pointer) return;
            this.pointers.delete(e.pointerId);
            if (this.pointers.size === 1) {
                // Щипок закончился, один палец остался — продолжаем тянуть с
                // его текущего места, без рывка.
                const pinch = this.pinch;
                this.pinch = null;
                const [rest] = this.pointers.values();
                this.startDrag(rest.x, rest.y);
                this.wasDragging = true;
                this.coastZoom(pinch);
                return;
            }
            if (this.pointers.size > 0) return;
            this.pinch = null;
            const dragged = this.wasDragging && this.isDragging;
            this.isDragging = false;
            if (dragged && e.type === 'pointerup') this.startInertia();
            if (!this.wasDragging && e.type === 'pointerup' && pointer.type !== 'mouse') this.checkDoubleTap(e);
            // сбрасываем флаг после текущего клика, чтобы перетаскивание не считалось кликом
            setTimeout(() => { this.wasDragging = false; }, 0);
        };
        this.container.addEventListener('pointerup', release);
        this.container.addEventListener('pointercancel', release);
        // Касания браузер считает точно: пальцев на экране нет — значит, и
        // тач-указателей нет, даже если отпускание потерялось.
        const sync = e => {
            if (e.touches.length) return;
            for (const [id, p] of this.pointers) if (p.type === 'touch') this.pointers.delete(id);
            if (this.pointers.size < 2) this.pinch = null;
            if (!this.pointers.size) this.isDragging = false;
        };
        this.container.addEventListener('touchend', sync, { passive: true });
        this.container.addEventListener('touchcancel', sync, { passive: true });
        // свернули приложение или ушли со страницы — жест точно закончился
        window.addEventListener('blur', () => this.resetPointers());
        window.addEventListener('pagehide', () => this.resetPointers());
        document.addEventListener('visibilitychange', () => { if (document.hidden) this.resetPointers(); });
        // Safari масштабирует всю страницу щипком поверх карты — не даём.
        for (const type of ['gesturestart', 'gesturechange']) {
            document.addEventListener(type, e => { if (document.body.classList.contains('in-game')) e.preventDefault(); }, { passive: false });
        }

        // Клавиатура на компьютере: + и − масштаб, стрелки — сдвиг.
        window.addEventListener('keydown', e => {
            if (e.target.closest && e.target.closest('input, textarea, select')) return;
            if (!document.body.classList.contains('in-game') || document.querySelector('.modal.active')) return;
            const step = 120;
            const pan = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
            if (e.key === '+' || e.key === '=') this.zoomBy(1.6);
            else if (e.key === '-' || e.key === '_') this.zoomBy(1 / 1.6);
            else if (pan) this.panBy(pan[0], pan[1]);
            else return;
            e.preventDefault();
        });

        window.addEventListener('resize', () => {
            const cx = this.camX + this.rect.width / (2 * this.pxPerUnit);
            const cy = this.camY + this.rect.height / (2 * this.pxPerUnit);
            this.measure();
            this.scale = this.clampScale(this.scale);
            this.centerOn(cx, cy);
            this.updateLOD();
            this.updateLabelVisibility();
            document.dispatchEvent(new CustomEvent('zoomLevelChanged', { detail: { isRegional: this.isRegionalZoom } }));
        });
    }

    resetPointers() {
        this.pointers.clear();
        this.pinch = null;
        this.isDragging = false;
    }

    startDrag(x, y) {
        this.isDragging = true;
        this.dragCamX = this.camX;
        this.dragCamY = this.camY;
        this.downX = x;
        this.downY = y;
        this.samples = [{ x, y, t: performance.now() }];
    }

    // Отпустили палец на ходу — карта катится дальше и плавно тормозит.
    startInertia() {
        const samples = this.samples || [];
        if (samples.length < 2) return;
        const first = samples[0], last = samples[samples.length - 1];
        const dt = last.t - first.t;
        if (dt <= 0 || performance.now() - last.t > 60) return;   // палец успел остановиться
        let vx = (last.x - first.x) / dt, vy = (last.y - first.y) / dt;   // px/мс
        const speed = Math.hypot(vx, vy);
        if (speed < 0.15) return;
        const cap = 4;
        if (speed > cap) { vx *= cap / speed; vy *= cap / speed; }
        let prev = performance.now();
        const step = now => {
            const elapsed = Math.min(now - prev, 40);
            prev = now;
            const k = this.pxPerUnit;
            this.camX -= (vx * elapsed) / k;
            this.camY -= (vy * elapsed) / k;
            this.applyCamera();
            const decay = Math.exp(-elapsed / 280);
            vx *= decay; vy *= decay;
            if (Math.hypot(vx, vy) > 0.02) this.inertiaFrame = requestAnimationFrame(step);
        };
        this.inertiaFrame = requestAnimationFrame(step);
    }

    // Развели пальцы на ходу — масштаб ещё немного едет и плавно тормозит.
    coastZoom(pinch) {
        const log = pinch && pinch.log;
        if (!log || log.length < 2) return;
        const a = log[0], b = log[log.length - 1], dt = b.t - a.t;
        if (dt < 15 || performance.now() - b.t > 90) return;
        let v = Math.max(-0.006, Math.min(0.006, Math.log(b.s / a.s) / dt));    // доля масштаба в мс
        if (Math.abs(v) < 0.0008) return;
        const pivot = { x: b.x, y: b.y }, anchor = this.clientToMap(b.x, b.y);
        let prev = performance.now();
        const step = now => {
            // оставшийся палец повёл карту — слушаемся его
            if (this.pinch || (this.isDragging && this.samples.length > 3)) return;
            const elapsed = Math.min(now - prev, 40);
            prev = now;
            this.placeCamera(this.scale * Math.exp(v * elapsed), anchor, pivot);
            if (this.isDragging) { this.dragCamX = this.camX; this.dragCamY = this.camY; }
            v *= Math.exp(-elapsed / 130);
            if (Math.abs(v) > 0.0002) this.wheelFrame = requestAnimationFrame(step);
        };
        this.wheelFrame = requestAnimationFrame(step);
    }

    wheelStep() {
        this.wheelFrame = null;
        if (!this.wheelTarget) return;
        const ratio = this.wheelTarget / this.scale;
        const next = Math.abs(Math.log(ratio)) < 0.004 ? this.wheelTarget : this.scale * Math.pow(ratio, 0.28);
        this.placeCamera(next, this.clientToMap(this.wheelPivot.x, this.wheelPivot.y), this.wheelPivot);
        if (next === this.wheelTarget) { this.wheelTarget = null; return; }
        this.wheelFrame = requestAnimationFrame(() => this.wheelStep());
    }

    // Двойное касание — приблизить в этой точке.
    checkDoubleTap(e) {
        const now = performance.now();
        const last = this.lastTap;
        this.lastTap = { x: e.clientX, y: e.clientY, t: now };
        if (last && now - last.t < 320 && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 30) {
            this.lastTap = null;
            this.zoomToward(e.clientX, e.clientY, 2);
        }
    }

    // Плавно приблизить в 'factor' раз, подтянув точку касания к центру.
    zoomToward(clientX, clientY, factor) {
        this.touched = true;
        this.measure();
        const safe = this.safeRect();
        const anchor = this.clientToMap(clientX, clientY);
        const screen = { x: (clientX + (safe.left + safe.right) / 2) / 2, y: (clientY + (safe.top + safe.bottom) / 2) / 2 };
        this.animateTo(anchor, screen, this.clampScale(this.scale * factor), 320);
    }

    panBy(dx, dy) {
        this.touched = true;
        this.measure();
        const center = { x: this.rect.left + this.rect.width / 2, y: this.rect.top + this.rect.height / 2 };
        const anchor = this.clientToMap(center.x + dx, center.y + dy);
        this.animateTo(anchor, center, this.scale, 220);
    }

    pinchState() {
        const [a, b] = [...this.pointers.values()];
        return { dist: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    }

    // --- подписи стран ---------------------------------------------------
    createCountryLabels() {
        this.labelLayer.innerHTML = '';
        this.countryLabels = [];
        const fragment = document.createDocumentFragment();

        for (const countryId of Object.keys(this.data.countries)) {
            const regions = Object.values(this.data.regions).filter(r => r.owner === countryId);
            if (!regions.length) continue;

            const component = this.largestComponent(regions, countryId);
            if (!component.length) continue;

            // центр — по площади на экране (px карты): крупные области
            // весомее, иначе подпись России тянуло бы к мелким субъектам
            let sumX = 0, sumY = 0, sumW = 0;
            let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
            for (const region of component) {
                const w = Math.sqrt(this.screenArea(region.id));
                sumX += region.lx * w; sumY += region.ly * w; sumW += w;
                // вписанный круг области: рамка могла бы захватить далёкий остров
                const r = RegionsDB[region.id].lr || 0;
                minX = Math.min(minX, region.lx - r); maxX = Math.max(maxX, region.lx + r);
                minY = Math.min(minY, region.ly - r); maxY = Math.max(maxY, region.ly + r);
            }
            const name = this.data.getCountry(countryId).name;
            // размах — по центрам и вписанным кругам областей: страна из
            // нескольких крупных областей не получает подпись меньше заслуженной
            const width = Math.max(maxX - minX, 4);
            const height = Math.max(maxY - minY, 4);
            // Размер подписи по размеру страны, но не больше 30 экранных
            // пикселей: иначе у России или Казахстана на телефоне на весь
            // экран растягивается одна буква.
            let fit = (width * 1.05) / Math.max(name.length * MapEngine.CAPS, 1);
            fit = Math.min(fit, height * 0.7);

            let x = sumX / sumW, y = sumY / sumW;
            // Вытянутая наискосок страна (Норвегия, Италия, Вьетнам): подпись —
            // вдоль неё, если так она выйдет заметно крупнее.
            const lean = this.axisOf(component);
            let angle = 0;
            if (lean) {
                const along = Math.min((lean.length * 0.8) / (name.length * MapEngine.CAPS), lean.width * 0.42);
                // узкая страна (Норвегия): поперёк подпись легла бы на соседа
                if (along > fit * 1.15 || lean.ratio > 7) { ({ x, y, angle } = lean); fit = along; }
            }
            const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
            text.setAttribute('x', x.toFixed(2));
            text.setAttribute('y', y.toFixed(2));
            if (angle) text.setAttribute('transform', `rotate(${angle.toFixed(1)} ${x.toFixed(2)} ${y.toFixed(2)})`);
            text.setAttribute('class', 'country-label');
            text.style.fontSize = `min(${fit.toFixed(3)}px, calc(var(--sw) * ${MapEngine.NAME_MAX}))`;
            text.textContent = name;
            fragment.appendChild(text);
            this.countryLabels.push({ el: text, fit, x, y, angle, text: name, own: countryId === this.data.playerCountry });
        }
        this.labelLayer.appendChild(fragment);
        this.updateLabelVisibility();
        this.scheduleDeclutter();
    }

    // Главная ось куска страны по настоящей форме областей (ShapesDB):
    // центр тяжести, угол, длина вдоль и ширина поперёк.
    axisOf(regions) {
        if (typeof ShapesDB === 'undefined') return null;
        let sum = 0, cx = 0, cy = 0;
        const list = this.mainland(regions).map(id => ShapesDB[id]).filter(Boolean);
        for (const [a, x, y] of list) { sum += a; cx += a * x; cy += a * y; }
        if (!sum) return null;
        cx /= sum; cy /= sum;
        let xx = 0, yy = 0, xy = 0;
        for (const [a, x, y, vx, vy, vxy] of list) {
            const w = a / sum, dx = x - cx, dy = y - cy;
            xx += w * (vx + dx * dx); yy += w * (vy + dy * dy); xy += w * (vxy + dx * dy);
        }
        const mean = (xx + yy) / 2, diff = Math.hypot((xx - yy) / 2, xy);
        const ratio = (mean + diff) / Math.max(1e-6, mean - diff);
        const angle = Math.atan2(2 * xy, xx - yy) / 2 * 180 / Math.PI;
        // почти круглую страну не наклоняем, а почти стоймя подписываем только узкую (Чили)
        if (ratio < 2.6 || Math.abs(angle) < 12 || (Math.abs(angle) > 66 && ratio < 5)) return null;
        return { x: cx, y: cy, angle, ratio, length: Math.sqrt(12 * (mean + diff)), width: Math.sqrt(12 * Math.max(0, mean - diff)) };
    }

    // Самый большой кусок без далёких островов: Норвегия — без Шпицбергена.
    mainland(regions) {
        const left = new Set(regions.map(r => r.id)), area = ids => ids.reduce((s, id) => s + (ShapesDB[id] ? ShapesDB[id][0] : 0), 0);
        const gap = (a, b) => Math.max(a.bx - b.bx - b.bw, b.bx - a.bx - a.bw, a.by - b.by - b.bh, b.by - a.by - a.bh);
        let best = [];
        while (left.size) {
            const part = [left.values().next().value];
            left.delete(part[0]);
            for (const id of part) for (const other of left) if (gap(RegionsDB[id], RegionsDB[other]) < 6) { left.delete(other); part.push(other); }
            if (area(part) > area(best)) best = part;
        }
        return best;
    }

    screenArea(id) {
        const r = RegionsDB[id].r || 0.5;
        return Math.PI * r * r;
    }

    // Крупнейший (по площади) связный кусок владений — чтобы подпись не
    // улетала в океан. Связь через далёкую переправу не считается: Французская
    // Гвиана, Аляска или Гавайи — отдельные куски, а не часть «материка».
    largestComponent(regions, countryId) {
        const own = new Set(regions.map(r => r.id));
        const gap = (a, b) => {
            const p = RegionsDB[a], q = RegionsDB[b];
            const dx = Math.max(0, p.bx - (q.bx + q.bw), q.bx - (p.bx + p.bw));
            const dy = Math.max(0, p.by - (q.by + q.bh), q.by - (p.by + p.bh));
            return Math.hypot(dx, dy);
        };
        const seen = new Set();
        let best = [], bestArea = -1;
        for (const region of regions) {
            if (seen.has(region.id)) continue;
            const component = [];
            let area = 0;
            const queue = [region.id];
            seen.add(region.id);
            while (queue.length) {
                const id = queue.pop();
                component.push(this.data.regions[id]);
                area += this.screenArea(id);
                for (const nextId of this.data.getNeighbors(id)) {
                    if (own.has(nextId) && !seen.has(nextId) && gap(id, nextId) <= MapEngine.LABEL_LINK_GAP) { seen.add(nextId); queue.push(nextId); }
                }
            }
            if (area > bestArea) { best = component; bestArea = area; }
        }
        return best;
    }

    // Подпись в центре области нужна только там, где нет города с её
    // именем: такую область и так называет город, стоящий на своём месте.
    createRegionLabels() {
        this.regionLabelLayer.innerHTML = '';
        this.regionLabels = [];
        this.cullLabels = [];
        const named = new Set(CitiesDB.map(c => c.regionId + '|' + c.name));
        const fragment = document.createDocumentFragment();

        for (const region of Object.values(this.data.regions)) {
            if (named.has(region.id + '|' + region.name)) continue;
            const info = RegionsDB[region.id];
            // Подпись не должна вылезать за пределы своей области: размер
            // ограничен вписанной окружностью (в единицах карты).
            const radius = info.lr || info.r;
            const fit = (radius * 1.8) / Math.max(region.name.length * 0.62, 1);
            const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
            text.setAttribute('x', region.lx);
            text.setAttribute('y', region.ly);
            text.setAttribute('class', 'region-label');
            text.style.fontSize = `min(calc(var(--sw) * 11), ${fit.toFixed(3)}px)`;
            text.textContent = region.name;
            fragment.appendChild(text);
            const item = { el: text, fit, x: region.lx, y: region.ly, text: region.name, kind: 'region' };
            this.regionLabels.push(item);
            this.cullLabels.push({ el: text, x: region.lx, y: region.ly, w: 0, h: 0, vis: true });
        }
        this.regionLabelLayer.appendChild(fragment);
        this.updateLabelVisibility();
    }

    // Слишком мелкую подпись читать нельзя — прячем её, пока не приблизят.
    updateLabelVisibility() {
        const k = this.pxPerUnit;
        const hide = (list, cap, minPx) => {
            if (!list) return;
            for (const label of list) {
                const rendered = Math.min(cap, label.fit * k);
                label.small = rendered < minPx;
                label.el.classList.toggle('too-small', label.small);
            }
        };
        hide(this.regionLabels, 11, 8);
        hide(this.countryLabels, MapEngine.NAME_MAX, 9);
    }

    scheduleLabelUpdate() {
        if (this.labelFrame) return;
        this.labelFrame = requestAnimationFrame(() => {
            this.labelFrame = null;
            this.updateLabelVisibility();
        });
    }

    // --- города ------------------------------------------------------------
    // Первый ярус — столицы и города, давшие имя области: видны, как только
    // карта переходит к областям. Второй ярус — остальные, при сильном
    // приближении. Точка стоит на реальном месте города.
    drawCities() {
        this.cityLayer.innerHTML = '';
        this.cullCities = [];
        this.cityItems = [];
        const fragment = document.createDocumentFragment();
        const ns = 'http://www.w3.org/2000/svg';
        for (const city of CitiesDB) {
            const region = this.data.getRegion(city.regionId);
            const main = city.isCapital || (region && region.name === city.name);
            const group = document.createElementNS(ns, 'g');
            group.setAttribute('class', `city-group ${main ? 'tier-1' : 'tier-2'}${city.isCapital ? ' capital' : ''}`);
            group.setAttribute('transform', `translate(${city.x},${city.y})`);

            const dot = document.createElementNS(ns, 'circle');
            dot.setAttribute('class', city.isCapital ? 'capital-marker' : 'city-marker');
            group.appendChild(dot);

            const label = document.createElementNS(ns, 'text');
            label.setAttribute('class', `${city.isCapital ? 'capital-label' : 'city-label'} right`);
            label.textContent = city.name;
            if (!city.isCapital) {
                group.classList.add(city.population > 1e6 ? 'big' : city.population > 2.5e5 ? 'mid' : 'small');
            }
            group.appendChild(label);

            fragment.appendChild(group);
            const cull = { el: group, x: city.x, y: city.y, w: 0, h: 0, vis: true };
            this.cullCities.push(cull);
            this.cityItems.push({
                cull, label, x: city.x, y: city.y, text: city.name, tier: main ? 1 : 2, inShown: city.regionId,
                size: city.isCapital ? 12.5 : city.population > 1e6 ? 12 : city.population > 2.5e5 ? 11 : 10,
                priority: (city.isCapital ? 3e9 : 0) + (main ? 1e9 : 0) + city.population,
            });
        }
        this.cityItems.sort((a, b) => b.priority - a.priority);
        this.cityLayer.appendChild(fragment);
    }

    // --- раскладка подписей без наложений -----------------------------------
    // Значки войск важнее всего и стоят всегда; подписи городов обходят их
    // (справа от точки, иначе слева), а если места нет — прячутся до
    // следующего приближения. Считается, когда камера остановилась.
    scheduleDeclutter() {
        clearTimeout(this.declutterTimer);
        const timer = this.declutterTimer = setTimeout(() => {
            const settle = () => { if (this.detail && !this.animating) this.detail.update(); this.declutter(); };
            if (document.hidden) { settle(); return; }
            // на слабом телефоне 90 мс — это один кадр: если в следующем карта
            // поехала дальше, таймер уже другой, и работа подождёт остановки
            requestAnimationFrame(() => setTimeout(() => { if (timer === this.declutterTimer) settle(); }, 0));
        }, 90);
    }

    declutter() {
        if (!this.rect || !this.cityItems) return;
        const k = this.pxPerUnit, lod = this.detailLevel;
        const W = this.rect.width, H = this.rect.height;
        const screen = (x, y) => ({ x: (x - this.camX) * k, y: (y - this.camY) * k });
        const onScreen = p => p.x > -80 && p.x < W + 80 && p.y > -30 && p.y < H + 30;

        // Занятые прямоугольники храним в сетке 64×64 px: проверка — только соседние ячейки.
        const CELL = 64, grid = new Map();
        const cells = (b, fn) => {
            for (let gx = Math.floor(b.x1 / CELL); gx <= Math.floor(b.x2 / CELL); gx++) {
                for (let gy = Math.floor(b.y1 / CELL); gy <= Math.floor(b.y2 / CELL); gy++) fn(gx + ':' + gy);
            }
        };
        const hit = b => {
            let found = false;
            cells(b, key => {
                if (found) return;
                for (const o of grid.get(key) || []) {
                    if (b.x1 < o.x2 && b.x2 > o.x1 && b.y1 < o.y2 && b.y2 > o.y1) { found = true; return; }
                }
            });
            return found;
        };
        const occupy = b => cells(b, key => { if (!grid.has(key)) grid.set(key, []); grid.get(key).push(b); });

        const regional = this.isRegionalZoom;
        // значок w×h со сдвигом dy: показать, если место свободно (или must)
        const mark = (m, w, h, dy = 0, must = false) => {
            const p = screen(m.x, m.y);
            if (!onScreen(p)) return;
            const box = { x1: p.x - w / 2 - 1, x2: p.x + w / 2 + 1, y1: p.y + dy - h / 2 - 1, y2: p.y + dy + h / 2 + 1 };
            const show = must || !hit(box);
            if (show) occupy(box);
            m.el.classList.toggle('crowded', !show);
            for (const extra of m.extra || []) extra.classList.toggle('crowded', !show);
        };

        // 1. свои войска и флот. Свои плашки, что налезли друг на друга,
        //    складываются в одну — с общей силой.
        const own = this.badges.filter(b => b.kind === 'own').sort((a, b) => b.power - a.power);
        if (regional) {
            const placed = [];
            for (const b of own) {
                b.p = screen(b.x, b.y);
                const into = placed.find(q => Math.abs(q.p.x - b.p.x) < (q.w + b.w) / 2 && Math.abs(q.p.y - b.p.y) < 16);
                b.el.classList.toggle('crowded', !!into);
                for (const extra of b.extra || []) extra.classList.toggle('crowded', !!into);
                if (into) { into.sum += b.power; continue; }
                b.w = 20 + b.label.length * 6.6;
                b.sum = b.power;
                placed.push(b);
            }
            for (const b of placed) {
                this.writeBadge(b, b.sum === b.power ? b.label : this.formatPower(b.sum));
                mark(b, b.w, 16, 0, true);
            }
        }
        for (const f of this.fleetMarks) if (f.own) mark(f, f.w, 16);
        // 2. названия стран: своё, потом от крупных к мелким. Тесно — подпись
        //    уменьшается и сдвигается вверх или вниз, и лишь потом прячется.
        if (lod === 0) {
            for (const c of this.countryLabels.filter(c => !c.small).sort((a, b) => (b.own - a.own) || b.fit - a.fit)) {
                const p = screen(c.x, c.y);
                if (!onScreen(p)) continue;
                let spot = null;
                for (const part of [1, 0.72, 0.5]) {
                    const size = Math.min(MapEngine.NAME_MAX, c.fit * k) * part;
                    if (size < 8.5) break;
                    for (const shift of [0, -0.7, 0.7]) {
                        const w = c.text.length * size * MapEngine.CAPS;
                        // наклонная подпись — цепочка коробок вдоль неё
                        const turn = c.angle * Math.PI / 180, n = c.angle ? Math.max(2, Math.ceil(w / (size * 1.4))) : 1;
                        const ox = p.x - Math.sin(turn) * shift * size, oy = p.y + Math.cos(turn) * shift * size;
                        const half = w / n / 2, hx = Math.abs(Math.cos(turn)) * half + Math.abs(Math.sin(turn)) * size * 0.45, hy = Math.abs(Math.sin(turn)) * half + Math.abs(Math.cos(turn)) * size * 0.45;
                        const boxes = Array.from({ length: n }, (_, i) => {
                            const s = -w / 2 + half * (2 * i + 1), x = ox + Math.cos(turn) * s, y = oy + Math.sin(turn) * s;
                            return { x1: x - hx, x2: x + hx, y1: y - hy, y2: y + hy };
                        });
                        if (boxes.some(hit)) continue;
                        boxes.forEach(occupy);
                        spot = { part, dy: shift * size };
                        break;
                    }
                    if (spot) break;
                }
                c.el.classList.toggle('crowded', !spot);
                if (!spot) continue;
                c.el.style.fontSize = `min(${(c.fit * spot.part).toFixed(3)}px, calc(var(--sw) * ${MapEngine.NAME_MAX * spot.part}))`;
                c.el.setAttribute('y', (c.y + spot.dy / k).toFixed(2));
            }
        }
        // 3. проливы: свои и закрытые — раньше прочих
        const ring = regional ? 22 : 15;
        for (const s of [...this.straitMarks].sort((a, b) => (b.own + b.blocked) - (a.own + a.blocked))) mark(s, ring, ring);
        // 4. чужие войска и флоты с известной силой
        if (regional) for (const b of this.badges) if (b.kind === 'ally' || b.kind === 'enemy') mark(b, b.w, 16);
        for (const f of this.fleetMarks) if (!f.own) mark(f, f.w, 16);
        // 5. войска соседей, о которых известно лишь, что они есть
        if (regional) for (const b of this.badges) if (b.kind === 'unknown') mark(b, b.w, 16);
        const extra = this.detail && regional ? this.detail.towns : [];
        const roomy = k >= 18;
        if (!roomy) for (const t of extra) if (t.label) t.label.classList.add('crowded');
        const shownCities = [...this.cityItems.filter(c => c.cull.vis && (lod === 2 || (lod === 1 && c.tier === 1) || (extra.length && roomy && c.inShown === this.detail.shown))),
            ...extra.filter(t => t.kind === 'town' && roomy)];
        for (const c of shownCities) {
            const p = screen(c.x, c.y);
            c.p = p;
            if (onScreen(p)) occupy({ x1: p.x - 4, x2: p.x + 4, y1: p.y - 4, y2: p.y + 4 });
        }
        // точки столиц среди названий стран — только на свободном месте
        for (const c of this.cityItems) {
            if (c.tier !== 1 || !c.cull.vis) continue;
            const p = lod === 0 && regional ? screen(c.x, c.y) : null;
            c.cull.el.classList.toggle('dot-crowded', !!p && hit({ x1: p.x - 4, x2: p.x + 4, y1: p.y - 4, y2: p.y + 4 }));
        }
        if (regional) for (const p of [...this.portMarks].sort((a, b) => b.own - a.own)) mark(p, 14, 14);

        const place = (item, p, centered) => {
            const w = item.text.length * item.size * 0.56 + 2, h = item.size + 2;
            const boxes = centered
                ? [['center', { x1: p.x - w / 2, x2: p.x + w / 2, y1: p.y - h / 2, y2: p.y + h / 2 }]]
                : [['right', { x1: p.x + 5, x2: p.x + 5 + w, y1: p.y - h / 2, y2: p.y + h / 2 }],
                   ['left', { x1: p.x - 5 - w, x2: p.x - 5, y1: p.y - h / 2, y2: p.y + h / 2 }]];
            for (const [side, box] of boxes) {
                if (!hit(box)) { occupy(box); return side; }
            }
            return null;
        };

        // сначала столицы и главные города, потом подписи областей, потом остальное
        const regionItems = lod >= 1 ? this.regionLabels.filter(r => !r.small) : [];
        const queue = [
            ...shownCities.filter(c => c.tier === 1).map(c => ['city', c]),
            ...regionItems.map(r => ['region', r]),
            ...shownCities.filter(c => c.tier >= 2).map(c => ['city', c]),
        ];
        const decided = new Set();
        for (const [kind, item] of queue) {
            decided.add(item);
            if (kind === 'city') {
                if (!onScreen(item.p)) continue;
                const side = place(item, item.p, false);
                item.label.classList.toggle('left', side === 'left');
                item.label.classList.toggle('right', side !== 'left');
                item.label.classList.toggle('crowded', !side);
            } else {
                const p = screen(item.x, item.y);
                p.y -= 16;   // подпись стоит над значком войск (см. .region-label)
                if (!onScreen(p)) continue;
                item.size = 11;
                item.el.classList.toggle('crowded', !place(item, p, true));
            }
        }
        // аэропорты — после подписей: значок не должен вытеснить имя столицы
        for (const t of extra) if (t.kind === 'airport') mark(t, 14, 14);
        // последними — моря: подпись стоит над центром зоны
        if (regional) for (const s of this.seaLabels) mark(s, s.text.length * 6.2, 11, -18);
    }

    // --- выбор цели ---------------------------------------------------------
    enableTargetSelection(validIds, targetClass = 'move-target') {
        const valid = new Set(validIds);
        for (const [id, path] of this.paths) {
            if (valid.has(id)) path.classList.add(targetClass);
            else path.classList.add('dimmed');
        }
    }

    disableTargetSelection() {
        for (const path of this.paths.values()) {
            path.classList.remove('move-target', 'attack-target', 'dimmed');
        }
    }

    formatPower(num) {
        if (num >= 1000000) return (num / 1000000).toFixed(1) + 'M';
        if (num >= 1000) return (num / 1000).toFixed(1) + 'K';
        return String(Math.floor(num));
    }

    // Сменить контур области (обычный ↔ точный) вместе со штриховкой заражения.
    setShape(id, d) {
        this.paths.get(id).setAttribute('d', d);
        if (this.detail && this.detail.shown === id) this.detail.reshape(d);
        const hatch = this.falloutKey && this.falloutLayer.querySelector(`.fallout-hatch[data-region="${id}"]`);
        if (hatch) hatch.setAttribute('d', d);
    }

    // --- ядерное заражение ------------------------------------------------------
    // Поверх области — жёлтая косая штриховка, в центре — значок ☢️ с числом
    // оставшихся ходов. Держится, пока длится заражение.
    drawFallout() {
        if (!this.falloutLayer || typeof Nuclear === 'undefined') return;
        const ns = 'http://www.w3.org/2000/svg';
        const hot = Object.keys((this.data.nuclear && this.data.nuclear.fallout) || {}).filter(id => Nuclear.fallout(this.data, id));
        const key = hot.map(id => `${id}:${this.data.nuclear.fallout[id]}`).join(',') + '@' + this.data.turn;
        if (key === this.falloutKey) return;
        this.falloutKey = key;
        this.falloutLayer.innerHTML = '';
        const fragment = document.createDocumentFragment();
        for (const id of hot) {
            const src = this.paths.get(id), region = this.data.getRegion(id);
            if (!src || !region) continue;
            const hatch = document.createElementNS(ns, 'path');
            hatch.setAttribute('d', src.getAttribute('d'));
            hatch.setAttribute('class', 'fallout-hatch');
            hatch.dataset.region = id;
            fragment.appendChild(hatch);
            const left = this.data.nuclear.fallout[id] - this.data.turn;
            const mark = document.createElementNS(ns, 'g');
            mark.setAttribute('class', 'fallout-mark');
            mark.setAttribute('transform', `translate(${region.lx},${region.ly})`);
            // над значком войск: тот стоит ровно в центре области
            mark.innerHTML = `<title>Радиоактивное заражение: ещё ${left} ход.</title><g class="badge-inner"><g transform="translate(0,-19)">`
                + `<rect x="-17" y="-8" width="34" height="16" rx="8"/><text class="fallout-ico" x="-8" y="0.5">☢</text><text x="4" y="0.5">${left}</text></g></g>`;
            fragment.appendChild(mark);
        }
        this.falloutLayer.appendChild(fragment);
    }

    // Дуга из a в b (t от 0 до 1): выгнута, чтобы встречные пути не сливались.
    static arc(a, b) {
        const dx = b.x - a.x, dy = b.y - a.y;
        const c = { x: (a.x + b.x) / 2 - dy * 0.18, y: (a.y + b.y) / 2 + dx * 0.18 };
        const at = t => ({
            x: (1 - t) * (1 - t) * a.x + 2 * (1 - t) * t * c.x + t * t * b.x,
            y: (1 - t) * (1 - t) * a.y + 2 * (1 - t) * t * c.y + t * t * b.y,
        });
        at.control = c;
        return at;
    }

    // Точка b или её копия за линией перемены дат — что ближе к a.
    static nearCopy(a, b) {
        const span = 832;   // ширина мира на карте (от −180° до 180°)
        return { x: b.x - a.x > span / 2 ? b.x - span : a.x - b.x > span / 2 ? b.x + span : b.x, y: b.y };
    }

    // --- стрелки приказов --------------------------------------------------------
    // Марш — светлая пунктирная стрелка, атака — красная сплошная. Приказы
    // по одному направлению сливаются в одну стрелку.
    drawOrders() {
        this.orderLayer.innerHTML = '';
        const mine = this.data.playerOrders();
        const arrows = new Map();
        for (const [key, kind] of [['movements', 'move'], ['attacks', 'attack']]) {
            for (const { order } of mine[key]) {
                const id = `${kind}:${order.from}>${order.to}`;
                if (!arrows.has(id)) arrows.set(id, { kind, from: order.from, to: order.to });
            }
        }
        const ns = 'http://www.w3.org/2000/svg';
        const fragment = document.createDocumentFragment();
        // походы эскадр — голубые стрелки между центрами морей
        const zones = typeof Navy !== 'undefined' ? Navy.zones() : {};
        for (const o of this.data.navalOrders || []) {
            if (o.cc !== this.data.playerCountry || !zones[o.from] || !zones[o.to]) continue;
            const id = `sea:${o.from}>${o.to}`;
            if (arrows.has(id)) continue;
            arrows.set(id, { kind: 'sea', a: zones[o.from], b: MapEngine.nearCopy(zones[o.from], zones[o.to]) });
        }
        // новая стрелка один раз прорисовывается от начала к цели
        const known = this.knownArrows || new Set();
        this.knownArrows = new Set(arrows.keys());
        for (const [id, { kind, from, to, a: pa, b: pb }] of arrows) {
            const center = id => { const r = this.data.getRegion(id); return r && { x: r.lx, y: r.ly }; };
            const a = pa || center(from), b = pb || center(to);
            if (!a || !b) continue;
            // концы отступают от центров, где стоят маркеры войск
            const at = MapEngine.arc(a, b), c = at.control;
            const p0 = at(0.12), p1 = at(0.86);
            const d = `M${p0.x.toFixed(2)},${p0.y.toFixed(2)} Q${c.x.toFixed(2)},${c.y.toFixed(2)} ${p1.x.toFixed(2)},${p1.y.toFixed(2)}`;
            for (const cls of ['order-halo', `order-arrow ${kind}`]) {
                const path = document.createElementNS(ns, 'path');
                path.setAttribute('d', d);
                path.setAttribute('class', known.has(id) ? cls : `${cls} fresh`);
                if (!known.has(id) && kind === 'attack') path.setAttribute('pathLength', '1');
                if (cls !== 'order-halo') path.setAttribute('marker-end', `url(#arrow-${kind})`);
                fragment.appendChild(path);
            }
        }
        this.orderLayer.appendChild(fragment);
    }

    // Области, которые сменили хозяина за ход: захваченные и потерянные.
    // Отметка держится до следующего хода.
    // Метка другого игрока: область пульсирует несколько секунд.
    pingRegion(id) {
        const path = this.paths.get(id);
        if (!path) return;
        path.classList.remove('pinged');
        void path.getBBox();   // перезапуск анимации
        path.classList.add('pinged');
        clearTimeout(this.pingTimers?.[id]);
        this.pingTimers = this.pingTimers || {};
        this.pingTimers[id] = setTimeout(() => path.classList.remove('pinged'), 7000);
    }

    markChanges(gained, lost) {
        for (const id of this.changed) this.paths.get(id)?.classList.remove('gained', 'lost');
        this.changed = [...gained, ...lost];
        for (const id of gained) this.paths.get(id)?.classList.add('gained');
        for (const id of lost) this.paths.get(id)?.classList.add('lost');
    }

    // Показать область: издалека — приблизить, вблизи — просто довести до центра.
    showRegion(id) {
        const region = this.data.getRegion(id);
        if (!region) return;
        if (this.isRegionalZoom) this.ensureVisible(region.lx, region.ly);
        else this.focusRegion(id);
    }

    // --- значки войск --------------------------------------------------------
    // Плашка с числом в визуальном центре области. Размер постоянный на
    // экране: внутренняя группа масштабируется на --k (1 px в единицах карты).
    drawArmyMarkers() {
        this.armyLayer.innerHTML = '';
        this.badges = [];
        this.cullBadges = [];
        const player = this.data.playerCountry;
        const ns = 'http://www.w3.org/2000/svg';
        const fragment = document.createDocumentFragment();
        const watched = typeof Navy !== 'undefined' ? Navy.watched(this.data, player) : new Set();

        const led = new Set(Generals.list(this.data, player).map(g => g.region));
        for (const region of Object.values(this.data.regions)) {
            const power = this.data.calculateRegionMilitaryPower(region.id);
            const isOwner = region.owner === player;
            // флот у берега видит гарнизон так же, как шпионы
            const reconActive = (region.reconActiveUntil && region.reconActiveUntil >= this.data.currentDate) || watched.has(region.id);
            let kind, label;
            if (isOwner) {
                if (power <= 0) continue;
                kind = 'own'; label = (led.has(region.id) ? '★' : '') + this.formatPower(power);
            } else if (Diplomacy.isAllied(this.data, player, region.owner)) {
                if (power <= 0) continue;
                kind = 'ally'; label = this.formatPower(power);
            } else if (reconActive) {
                kind = 'enemy'; label = this.formatPower(power);
            } else if (this.data.isNeighborToPlayer(region.id)) {
                kind = 'unknown'; label = '?';
            } else {
                continue;
            }
            const outer = document.createElementNS(ns, 'g');
            outer.setAttribute('class', `army-badge ${kind}`);
            outer.setAttribute('transform', `translate(${region.lx},${region.ly})`);
            fragment.appendChild(outer);
            const badge = { el: outer, x: region.lx, y: region.ly, kind, power, label };
            this.writeBadge(badge, label);
            this.badges.push(badge);
            this.cullBadges.push({ el: outer, x: region.lx, y: region.ly, w: 0, h: 0, vis: true });
        }
        // рядом — войска союзников в области: свои зелёные, чужие синие, со щитом
        for (const [regionId] of Object.entries(this.data.garrisons || {})) {
            const region = this.data.regions[regionId];
            const list = this.data.garrisonsIn(regionId);
            const seen = region.owner === player || list.some(g => g.cc === player) || Diplomacy.isAllied(this.data, player, region.owner);
            if (!seen) continue;
            // сдвиг — в единицах значка: значки масштабируются вокруг своей точки
            const main = this.badges.find(b => b.x === region.lx && b.y === region.ly);
            let x = main ? main.w / 2 + 2 : 0;
            for (const g of list) {
                const label = '🛡' + this.formatPower(this.data.armyPower(g.army, g.cc));
                const w = 14 + label.length * 6;
                const outer = document.createElementNS(ns, 'g');
                outer.setAttribute('class', `army-badge garrison ${g.cc === player ? 'mine' : 'ally'}`);
                outer.setAttribute('transform', `translate(${region.lx},${region.ly})`);
                outer.innerHTML = `<g class="badge-inner"><rect x="${x}" y="-8" width="${w}" height="16" rx="2"/>`
                    + `<text x="${x + 4}" y="0.5">${label}</text></g>`;
                fragment.appendChild(outer);
                this.cullBadges.push({ el: outer, x: region.lx, y: region.ly, w: 0, h: 0, vis: true });
                if (main) main.extra = [...(main.extra || []), outer];
                x += w + 2;
            }
        }
        this.armyLayer.appendChild(fragment);
        this.drawSeas();
        this.drawPorts();
        this.drawFleets();
        this.drawStraits();
        this.cull();
        this.scheduleDeclutter();
    }

    // Плашка значка войск: число по центру области, ширина — по числу.
    writeBadge(badge, label) {
        if (badge.shown === label) return;
        badge.shown = label;
        const w = badge.w = 20 + label.length * 6.6;
        badge.el.innerHTML = `<g class="badge-inner"><rect x="${-w / 2}" y="-8" width="${w}" height="16" rx="2"/>`
            + `<rect class="badge-tick" x="${-w / 2 + 4}" y="-4" width="4" height="8"/>`
            + `<text x="${-w / 2 + 12}" y="0.5">${label}</text></g>`;
    }

    // --- моря, порты, флоты -------------------------------------------------------
    // Морские зоны рисуются один раз: контуры под сушей, границы между ними
    // по воде, подписи морей — по одной на море (его главная зона).
    drawSeas() {
        if (!this.seaZoneLayer || this.seaZoneLayer.childElementCount || typeof SeasDB === 'undefined') return;
        const ns = 'http://www.w3.org/2000/svg';
        const frag = document.createDocumentFragment();
        for (const [id, z] of Object.entries(SeasDB.zones)) {
            if (!z.path) continue;
            const p = document.createElementNS(ns, 'path');
            p.setAttribute('class', 'sea-zone');
            p.setAttribute('d', z.path);
            p.setAttribute('fill-rule', 'evenodd');
            p.dataset.zone = id;
            const title = document.createElementNS(ns, 'title');
            title.textContent = z.name;
            p.appendChild(title);
            frag.appendChild(p);
            this.seaZones.set(id, p);
        }
        for (const chunk of MapEngine.seaBorderChunks(SeasDB.borders || '')) {
            const borders = document.createElementNS(ns, 'path');
            borders.setAttribute('class', 'sea-borders');
            borders.setAttribute('d', chunk.d);
            frag.appendChild(borders);
            this.cullSeas.push({ el: borders, x: chunk.x, y: chunk.y, w: chunk.w, h: chunk.h, vis: true });
        }
        this.seaZoneLayer.appendChild(frag);
        for (const z of Object.values(SeasDB.zones)) {
            if (!z.head) continue;
            const g = document.createElementNS(ns, 'g');
            g.setAttribute('class', 'sea-label');
            g.setAttribute('transform', `translate(${z.x},${z.y})`);
            g.innerHTML = `<g class="badge-inner"><text y="-15">${z.sea}</text></g>`;
            this.seaLayer.appendChild(g);
            this.seaLabels.push({ el: g, x: z.x, y: z.y, text: z.sea });
        }
    }

    // Границы морей — кусками по квадратам карты: рисуются только видимые.
    // Одной линией на весь мир браузер пересчитывал её штрихи каждый кадр,
    // и карта двигалась в полтора раза медленнее.
    static seaBorderChunks(d, cell = 60) {
        const chunks = new Map();
        for (const line of d.split('M')) {
            const n = line.match(/-?\d+(?:\.\d+)?/g);
            if (!n) continue;
            const key = `${Math.floor(n[0] / cell)}:${Math.floor(n[1] / cell)}`;
            let c = chunks.get(key);
            if (!c) chunks.set(key, c = { d: '', x1: Infinity, y1: Infinity, x2: -Infinity, y2: -Infinity });
            c.d += 'M' + line;
            for (let i = 0; i + 1 < n.length; i += 2) {
                c.x1 = Math.min(c.x1, +n[i]); c.x2 = Math.max(c.x2, +n[i]);
                c.y1 = Math.min(c.y1, +n[i + 1]); c.y2 = Math.max(c.y2, +n[i + 1]);
            }
        }
        return [...chunks.values()].map(c => ({ d: c.d, x: c.x1, y: c.y1, w: c.x2 - c.x1, h: c.y2 - c.y1 }));
    }

    // Подсветка морей, куда эскадра дойдёт за ход (null — снять).
    setFleetTargets(zones) {
        this.fleetTargets = zones && zones.size ? zones : null;
        for (const [id, el] of this.seaZones) el.classList.toggle('fleet-target', !!this.fleetTargets && this.fleetTargets.has(id));
        this.svg.classList.toggle('fleet-picking', !!this.fleetTargets);
    }

    // Порты: у реального — в городе, у построенного — у берега области.
    drawPorts() {
        if (!this.portLayer || typeof Shipping === 'undefined' || typeof SeasDB === 'undefined') return;
        const ns = 'http://www.w3.org/2000/svg';
        const player = this.data.playerCountry;
        this.portLayer.innerHTML = '';
        this.portMarks = [];
        for (const m of Shipping.portMarks(this.data)) {
            const region = this.data.regions[m.region];
            const g = document.createElementNS(ns, 'g');
            g.setAttribute('class', `port-mark${region.owner === player ? ' own' : ''}${Navy.blockaded(this.data, region) ? ' blockaded' : ''}`);
            g.dataset.region = m.region;
            g.setAttribute('transform', `translate(${m.x},${m.y})`);
            g.innerHTML = `<title>Порт ${m.name} · уровень ${region.development.port}</title><g class="badge-inner"><circle r="7"/><text y="0.5">⚓</text></g>`;
            this.portLayer.appendChild(g);
            this.portMarks.push({ el: g, x: m.x, y: m.y, own: region.owner === player });
        }
    }

    // Флоты — как значки армий, в центре своего моря: свой, союзники, враги,
    // прочие. Чужие (кроме союзных) видны только у наших берегов, рядом с
    // нашими эскадрами и по данным разведки.
    drawFleets() {
        if (!this.fleetLayer || typeof Navy === 'undefined') return;
        const ns = 'http://www.w3.org/2000/svg';
        const player = this.data.playerCountry;
        const zones = Navy.zones();
        const sight = Navy.sight(this.data, player);
        this.fleetLayer.innerHTML = '';
        this.fleetMarks = [];
        for (const [zone, byCc] of Object.entries(this.data.navy || {})) {
            const z = zones[zone];
            if (!z) continue;
            const sides = { own: 0, ally: 0, enemy: 0, other: 0 };
            for (const [cc, ships] of Object.entries(byCc)) {
                const kind = cc === player ? 'own' : Diplomacy.isAllied(this.data, cc, player) ? 'ally' : this.data.isAtWar(cc, player) ? 'enemy' : 'other';
                if ((kind === 'other' || kind === 'enemy') && !sight.has(zone)) continue;
                sides[kind] += Navy.power(ships);
            }
            const parts = Object.entries(sides).filter(([, p]) => p > 0);
            if (!parts.length) continue;
            const widths = parts.map(([, p]) => 26 + String(p).length * 6.6);
            const start = -(widths.reduce((a, b) => a + b, 0) + (parts.length - 1) * 3) / 2;
            let x = start;
            const g = document.createElementNS(ns, 'g');
            g.setAttribute('class', 'fleet-mark');
            g.dataset.zone = zone;
            g.setAttribute('transform', `translate(${z.x},${z.y})`);
            g.innerHTML = `<title>${z.name}</title><g class="badge-inner">${parts.map(([kind, p], i) => {
                const w = widths[i];
                const out = `<g class="army-badge fleet ${kind}"><rect x="${x}" y="-8" width="${w}" height="16" rx="2"/>`
                    + `<text class="fleet-ico" x="${x + 9}" y="0.5">⛴</text><text x="${x + 17}" y="0.5">${p}</text></g>`;
                x += w + 3;
                return out;
            }).join('')}</g>`;
            this.fleetLayer.appendChild(g);
            this.fleetMarks.push({ el: g, x: z.x, y: z.y, w: -2 * start, own: sides.own > 0 });
        }
    }

    // --- проливы -------------------------------------------------------------
    // Значок на границе двух морей глазами игрока: ⇄ — проход свободен,
    // 💰 — платный, ⛔ — закрыт для него. Свой пролив — в светлом кольце.
    drawStraits() {
        if (!this.straitLayer || typeof STRAITS === 'undefined') return;
        const ns = 'http://www.w3.org/2000/svg';
        const player = this.data.playerCountry;
        this.straitLayer.innerHTML = '';
        this.straitMarks = [];
        for (const [id, s] of Object.entries(STRAITS)) {
            const own = Shipping.keepers(this.data, id).includes(player);
            const pass = Shipping.passage(this.data, id, player);
            const state = own ? 'own' : pass.blocked ? 'blocked' : pass.fee ? 'fee' : 'open';
            const icon = pass.blocked && !own ? '⛔' : pass.fee && !own ? '💰' : '⇄';
            const [x, y] = Shipping.markOf(id);
            const g = document.createElementNS(ns, 'g');
            g.setAttribute('class', `strait-mark ${state}`);
            g.dataset.strait = id;
            g.setAttribute('transform', `translate(${x},${y})`);
            g.innerHTML = `<title>${s.name}</title><g class="badge-inner"><circle r="11"/><text y="0.5">${icon}</text></g>`;
            this.straitLayer.appendChild(g);
            this.straitMarks.push({ el: g, x, y, own, blocked: state === 'blocked' });
        }
        this.scheduleDeclutter();
    }
}

// Области дальше этого (px карты, ~200 км у экватора) — отдельный кусок
// страны для подписи: заморские владения её не сдвигают.
MapEngine.LABEL_LINK_GAP = 6;

// На сколько может уйти масштаб, прежде чем толщина линий пересчитается
// посреди движения (см. applyCamera).
MapEngine.STROKE_STEP = 1.12;
MapEngine.NAME_MAX = 30;       // крупнейшая подпись страны, экранных пикселей
MapEngine.CAPS = 0.78;         // ширина прописной буквы с разрядкой, долей кегля
