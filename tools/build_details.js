#!/usr/bin/env node
'use strict';
// =====================================================================
// ПОДРОБНЫЙ СЛОЙ КАРТЫ — то, что видно вблизи
//
//   node tools/build_details.js            — вся карта (~3 мин)
//   ONLY=UA,PL node tools/build_details.js — только эти страны
//   ONLY=water …                           — только крупные реки и озёра
//
// Берёт готовую карту (js/data/RegionsDB.js) и для каждой страны пишет
// js/data/detail/XX.js: контуры тех же областей по данным 1:10m, линии
// границ, застройку городов, дороги, железные дороги, реки, озёра,
// аэропорты и посёлки. Номера, соседи и правила игры от этих файлов не
// зависят — это только рисунок; игра грузит файл страны, когда её
// приблизили (js/MapDetail.js). Крупные озёра и реки, видные издалека, —
// в js/data/WaterDB.js.
//
// Источник — Natural Earth 1:10m (общественное достояние). Файлы (~200 МБ)
// скачиваются при первом запуске в tools/.cache и в репозиторий не входят.
// После build_map.js, если карта изменилась, запустить и этот генератор.
// =====================================================================
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync, fork } = require('child_process');
const os = require('os');
const pc = require('polygon-clipping');
const G = require('./lib/geo');
const source = require('./lib/source');
const { buildBorders, relPath } = require('./lib/borders');

const DATA = path.join(__dirname, '..', 'js', 'data');
const OUT = path.join(DATA, 'detail');
const CACHE = process.env.NE_CACHE || path.join(__dirname, '.cache');
const NE_URL = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/';
const ONLY = process.env.ONLY ? new Set(process.env.ONLY.split(',')) : null;

const ISLAND_KM2 = 60;      // острова мельче на карте не нужны и вблизи
const TOL = 0.01;           // упрощение линий: около пикселя при самом сильном приближении
const PART_KB = 300;        // файл страны больше — делим на части по областям
const STRIP = 0.7;          // на сколько область продолжается к более подробному берегу
const DIGITS = 3;

// --- исходные файлы --------------------------------------------------
function layer(name) {
    const file = path.join(CACHE, `ne_10m_${name}.geojson`);
    if (!fs.existsSync(file)) {
        fs.mkdirSync(CACHE, { recursive: true });
        console.log(`  скачиваем ${name}…`);
        execFileSync('curl', ['-sfL', '-m', '600', '-o', file + '.part', `${NE_URL}ne_10m_${name}.geojson`], { stdio: 'inherit' });
        fs.renameSync(file + '.part', file);
    }
    return JSON.parse(fs.readFileSync(file, 'utf8')).features.filter(f => f.geometry);
}
const pt = ([lon, lat]) => [G.lonToX(lon), G.latToY(Math.max(source.LAT_MIN, Math.min(source.LAT_MAX, lat)))];

// --- прежняя карта ----------------------------------------------------
function loadRegions() {
    const ctx = {};
    require('vm').createContext(ctx);
    require('vm').runInContext(fs.readFileSync(path.join(DATA, 'RegionsDB.js'), 'utf8') + ';globalThis.R=RegionsDB;', ctx);
    const out = {};
    for (const [id, r] of Object.entries(ctx.R)) (out[r.cc] = out[r.cc] || []).push({ id, cc: r.cc, name: r.name, x: r.lx, y: r.ly, rings: G.parsePath(r.path) });
    return out;
}

// --- упрощение (Дуглас — Пекер) ---------------------------------------
function simplify(pts, tol) {
    if (pts.length < 3) return pts;
    const keep = new Uint8Array(pts.length);
    keep[0] = keep[pts.length - 1] = 1;
    const stack = [[0, pts.length - 1]];
    const t2 = tol * tol;
    while (stack.length) {
        const [a, b] = stack.pop();
        let best = -1, bd = t2;
        for (let i = a + 1; i < b; i++) {
            const d = G.segDist2(pts[i][0], pts[i][1], pts[a][0], pts[a][1], pts[b][0], pts[b][1]);
            if (d > bd) { bd = d; best = i; }
        }
        if (best >= 0) { keep[best] = 1; stack.push([a, best], [best, b]); }
    }
    return pts.filter((_, i) => keep[i]);
}
function simplifyClosed(ring, tol) {
    let far = 1, fd = -1;
    for (let i = 1; i < ring.length - 1; i++) { const d = (ring[i][0] - ring[0][0]) ** 2 + (ring[i][1] - ring[0][1]) ** 2; if (d > fd) { fd = d; far = i; } }
    return [...simplify(ring.slice(0, far + 1), tol), ...simplify(ring.slice(far), tol).slice(1)];
}

// --- общие дуги областей ---------------------------------------------
// Контуры областей разбираем на дуги между узлами (точками, где сходятся
// три контура или граница выходит к морю): дугу по обе стороны правим
// одинаково, и между областями не появляется щелей.
const key = p => `${Math.round(p[0] * 1000)},${Math.round(p[1] * 1000)}`;

// Вершина соседа, лежащая на середине нашей стороны, — тоже наша вершина.
function weld(regions, eps = 0.004) {
    const CELL = 0.5, grid = new Map(), seen = new Set();
    for (const r of regions) for (const ring of r.rings) for (const p of ring) {
        const k = key(p);
        if (seen.has(k)) continue;
        seen.add(k);
        const c = `${Math.floor(p[0] / CELL)},${Math.floor(p[1] / CELL)}`;
        if (!grid.has(c)) grid.set(c, []);
        grid.get(c).push(p);
    }
    for (const r of regions) r.rings = r.rings.map(ring => {
        const out = [];
        for (let i = 0; i < ring.length - 1; i++) {
            const a = ring[i], b = ring[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], len2 = dx * dx + dy * dy;
            out.push(a);
            if (len2 < 1e-9) continue;
            const on = [];
            for (let x = Math.floor(Math.min(a[0], b[0]) / CELL); x <= Math.floor(Math.max(a[0], b[0]) / CELL); x++)
                for (let y = Math.floor(Math.min(a[1], b[1]) / CELL); y <= Math.floor(Math.max(a[1], b[1]) / CELL); y++)
                    for (const p of grid.get(`${x},${y}`) || []) {
                        const t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2;
                        if (t <= 0 || t >= 1 || key(p) === key(a) || key(p) === key(b)) continue;
                        if (G.segDist2(p[0], p[1], a[0], a[1], b[0], b[1]) < eps * eps) on.push([t, p]);
                    }
            on.sort((u, v) => u[0] - v[0]);
            for (const [, p] of on) out.push(p);
        }
        out.push(out[0]);
        return out.filter((p, i) => !i || key(p) !== key(out[i - 1]));
    });
}

// Сглаживание внутренних границ (Чайкин) и нормали внешних.
function prepareShapes(regions) {
    weld(regions);
    const edge = (a, b) => { const p = key(a), q = key(b); return p < q ? p + '|' + q : q + '|' + p; };
    const count = new Map(), degree = new Map();
    const each = fn => { for (const r of regions) for (const ring of r.rings) for (let i = 0; i < ring.length - 1; i++) fn(ring[i], ring[i + 1], r); };
    each((a, b) => { const e = edge(a, b); if (!count.has(e)) { count.set(e, 0); for (const p of [a, b]) degree.set(key(p), (degree.get(key(p)) || 0) + 1); } count.set(e, count.get(e) + 1); });
    const outer = (a, b) => count.get(edge(a, b)) === 1;
    const coastal = new Set();
    each((a, b) => { if (outer(a, b)) { coastal.add(key(a)); coastal.add(key(b)); } });
    const node = p => degree.get(key(p)) !== 2 || coastal.has(key(p));
    const chaikin = line => {
        for (let round = 0; round < 2; round++) {
            const out = [line[0]];
            for (let i = 0; i < line.length - 1; i++) {
                const a = line[i], b = line[i + 1];
                if (i > 0) out.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25]);
                if (i < line.length - 2) out.push([a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
            }
            out.push(line[line.length - 1]);
            line = out;
        }
        return line;
    };
    // нормали: наружу, в сторону моря или соседней страны
    const normals = new Map();
    for (const r of regions) for (const ring of r.rings) {
        for (let i = 0; i < ring.length - 1; i++) {
            const a = ring[i], b = ring[i + 1];
            if (!outer(a, b)) continue;
            const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1;
            let n = [dy / len, -dx / len];
            const m = [(a[0] + b[0]) / 2 + n[0] * 1e-3, (a[1] + b[1]) / 2 + n[1] * 1e-3];
            if (r.rings.reduce((s, q) => s !== G.pointInRing(m, q), false)) n = [-n[0], -n[1]];
            (r.outer = r.outer || []).push([a, b]);
            for (const p of [a, b]) { const s = normals.get(key(p)) || [0, 0]; normals.set(key(p), [s[0] + n[0], s[1] + n[1]]); }
        }
    }
    const away = p => { const n = normals.get(key(p)), l = Math.hypot(n[0], n[1]) || 1; return [p[0] + n[0] / l * STRIP, p[1] + n[1] / l * STRIP]; };
    for (const r of regions) {
        r.strips = (r.outer || []).map(([a, b]) => [[a, b, away(b), away(a), a]]);
        r.rings = r.rings.map(ring => {
            const n = ring.length - 1;
            let start = -1;
            for (let i = 0; i < n; i++) if (node(ring[i])) { start = i; break; }
            if (start < 0) return ring;
            const out = [];
            let arc = [ring[start]];
            for (let s = 1; s <= n; s++) {
                const p = ring[(start + s) % n];
                arc.push(p);
                if (!node(p)) continue;
                const line = arc.length > 2 ? chaikin(arc) : arc;
                out.push(...line.slice(0, -1));
                arc = [p];
            }
            out.push(out[0]);
            return out;
        });
    }
}

// Кольца области → мультиполигон (дыры — внутрь своих контуров).
function ringsToMulti(rings) {
    return pc.xor(...rings.filter(r => r.length >= 4).map(r => [[r]]));
}

const bboxHit = (a, b, pad = 0) => a[0] <= b[2] + pad && a[2] >= b[0] - pad && a[1] <= b[3] + pad && a[3] >= b[1] - pad;
const tryPc = (op, ...args) => { try { return pc[op](...args); } catch (e) { return null; } };

// --- области по контурам 1:10m ----------------------------------------
// Подробная страна делится прежними границами областей. Полоски берега,
// которых на грубой карте не было, достаются области напротив.
function hiRegions(country, regions, adminShapes) {
    if (regions.length === 1) return { [regions[0].id]: country.mp };
    if (adminShapes) for (const r of regions) { r.mp = adminShapes.get(r.name); r.strips = []; if (!r.mp) throw new Error(`${r.id} ${r.name}: нет контура региона`); }
    else {
        prepareShapes(regions);
        for (const r of regions) r.mp = ringsToMulti(r.rings);
    }
    for (const r of regions) { r.box = G.bboxOf(r.mp); r.out = []; r.stripBoxes = r.strips.map(s => G.bboxOf([s])); }
    const lost = [];
    // только куски области рядом с этим островом: у архипелагов это в десятки раз быстрее
    for (const r of regions) r.pieces = r.mp.map(p => ({ p, box: G.bboxOf([p]) }));
    const close = (r, box) => r.pieces.filter(q => bboxHit(box, q.box)).map(q => q.p);
    for (const poly of country.mp) {
        const box = G.bboxOf([poly]);
        const near = regions.filter(r => bboxHit(box, r.box)).map(r => ({ r, mp: close(r, box) })).filter(n => n.mp.length);
        let rest = [poly];
        for (const { r, mp } of near) {
            const part = tryPc('intersection', [poly], mp);
            if (part && part.length) r.out.push(...part);
        }
        if (near.length) rest = tryPc('difference', [poly], ...near.map(n => n.mp)) || [];
        for (const piece of rest) {
            if (Math.abs(G.ringArea(piece[0])) < 1e-7) continue;
            const pb = G.bboxOf([piece]);
            const touch = regions.filter(r => r.stripBoxes.some(s => bboxHit(pb, s)));
            let left = [piece];
            if (touch.length > 1) for (const r of touch) {
                if (!left.length) break;
                const strips = r.strips.filter((_, i) => bboxHit(pb, r.stripBoxes[i]));
                const area = tryPc('union', ...strips.map(s => [s]));
                if (!area) continue;
                const part = tryPc('intersection', left, area);
                if (!part || !part.length) continue;
                r.out.push(...part);
                left = tryPc('difference', left, area) || [];
            }
            for (const p of left) lost.push(p);
        }
    }
    // остатки — ближайшей области
    for (const poly of lost) {
        const ring = poly[0];
        if (Math.abs(G.ringArea(ring)) < 1e-6) continue;
        const step = Math.max(1, Math.floor(ring.length / 24));
        let best = null, bd = Infinity;
        for (const r of regions) {
            let d = 0, n = 0;
            for (let i = 0; i < ring.length; i += step) { d += edgeDist(ring[i], r); n++; }
            if (d / n < bd) { bd = d / n; best = r; }
        }
        best.out.push(poly);
    }
    const out = {};
    for (const r of regions) out[r.id] = (r.out.length > 1 ? tryPc('union', ...r.out.map(p => [p])) : r.out) || r.out;
    return out;
}
function edgeDist(p, r) {
    let best = Infinity;
    for (const poly of r.mp) for (const ring of poly) for (let i = 0; i < ring.length - 1; i += 1) {
        const d = G.segDist2(p[0], p[1], ring[i][0], ring[i][1], ring[i + 1][0], ring[i + 1][1]);
        if (d < best) best = d;
    }
    return Math.sqrt(best);
}

// Контуры регионов США, Канады, России и Украины без упрощения —
// с теми же объединениями, что и на карте игры (prepare_admin1.js).
function adminShapes(cc, features) {
    const { SOURCES, MERGE, TO_UA, KEEP_NAME, CAPITALS } = require('./prepare_admin1');
    if (!SOURCES[cc]) return null;
    const byKey = new Map(), names = new Map();
    for (const f of features) {
        const p = f.properties;
        const crimea = p.iso_a2 === 'RU' && TO_UA.has(p.name);
        if (crimea ? cc !== 'UA' : p.iso_a2 !== cc) continue;
        const target = crimea ? 'Crimea' : (MERGE[cc] || {})[p.name] || p.name;
        if (!byKey.has(target)) byKey.set(target, []);
        byKey.get(target).push(source.geometryToMulti(f.geometry));
        if (target === p.name && KEEP_NAME.has(cc)) names.set(target, p.name_ru);
    }
    const out = new Map();
    for (const [k, list] of byKey) {
        const name = names.get(k) || (CAPITALS[cc] || {})[k];
        if (name) out.set(name, list.length > 1 ? pc.union(...list) : list[0]);
    }
    return out;
}

// --- в какой области точка --------------------------------------------
class Locator {
    constructor(shapes) {
        this.STEP = 0.1;
        this.list = shapes.map(({ id, mp }) => {
            const rows = new Map();
            for (const poly of mp) for (const ring of poly) for (let i = 0; i < ring.length - 1; i++) {
                const a = ring[i], b = ring[i + 1];
                for (let y = Math.floor(Math.min(a[1], b[1]) / this.STEP); y <= Math.floor(Math.max(a[1], b[1]) / this.STEP); y++) {
                    if (!rows.has(y)) rows.set(y, []);
                    rows.get(y).push(a, b);
                }
            }
            return { id, mp, box: G.bboxOf(mp), rows };
        });
        this.CELL = 4;
        this.grid = new Map();
        for (const s of this.list) for (let x = Math.floor(s.box[0] / this.CELL); x <= Math.floor(s.box[2] / this.CELL); x++)
            for (let y = Math.floor(s.box[1] / this.CELL); y <= Math.floor(s.box[3] / this.CELL); y++) {
                const k = `${x},${y}`;
                if (!this.grid.has(k)) this.grid.set(k, []);
                this.grid.get(k).push(s);
            }
    }
    inside(s, x, y) {
        if (x < s.box[0] || x > s.box[2] || y < s.box[1] || y > s.box[3]) return false;
        const row = s.rows.get(Math.floor(y / this.STEP));
        if (!row) return false;
        let on = false;
        for (let i = 0; i < row.length; i += 2) {
            const a = row[i], b = row[i + 1];
            if ((a[1] > y) !== (b[1] > y) && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) on = !on;
        }
        return on;
    }
    at(x, y, hint) {
        if (hint && this.inside(hint, x, y)) return hint;
        return (this.grid.get(`${Math.floor(x / this.CELL)},${Math.floor(y / this.CELL)}`) || []).find(s => this.inside(s, x, y)) || null;
    }
    // ломаная → куски по областям
    split(line, emit) {
        let cur = this.at(line[0][0], line[0][1]), run = [line[0]];
        for (let i = 1; i < line.length; i++) {
            const a = line[i - 1], b = line[i], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.05));
            let t0 = 0;
            for (let k = 1; k <= n; k++) {
                const t = k / n, s = this.at(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, cur);
                if (s !== cur) {
                    let lo = t0, hi = t;
                    for (let q = 0; q < 6; q++) { const m = (lo + hi) / 2; if (this.at(a[0] + (b[0] - a[0]) * m, a[1] + (b[1] - a[1]) * m, cur) === cur) lo = m; else hi = m; }
                    const c = [a[0] + (b[0] - a[0]) * hi, a[1] + (b[1] - a[1]) * hi];
                    run.push(c);
                    if (cur && run.length > 1) emit(cur, run);
                    run = [c];
                    cur = s;
                }
                t0 = t;
            }
            run.push(b);
        }
        if (cur && run.length > 1) emit(cur, run);
    }
    // контур целиком — области, где больше всего его вершин
    owner(ring) {
        const votes = new Map();
        const step = Math.max(1, Math.floor(ring.length / 60));
        for (let i = 0; i < ring.length - 1; i += step) { const s = this.at(ring[i][0], ring[i][1]); if (s) votes.set(s, (votes.get(s) || 0) + 1); }
        let best = null;
        for (const [s, n] of votes) if (!best || n > votes.get(best)) best = s;
        return best;
    }
}

const eachLine = (f, fn) => { for (const line of f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.coordinates) { if (line.length > 1) fn(line.map(pt)); } };
const eachPoly = (f, fn) => { for (const poly of f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates) fn(poly.map(r => r.map(pt))); };
const crossesEdge = line => line.some((p, i) => i && Math.abs(p[0] - line[i - 1][0]) > 300);

function polyPath(rings, tol, digits = DIGITS) {
    return rings.map(r => (r.length > 8 ? simplifyClosed(r, tol) : r)).filter(r => r.length >= 4 && Math.abs(G.ringArea(r)) > 1e-6)
        .map(r => relPath(r, digits, true)).filter(Boolean).join('');
}

// Контуры областей упрощаем по дугам: вершины, где меняется набор
// соседей, остаются на месте, поэтому общие границы совпадают.
function simplifyShapes(shapes) {
    const uses = new Map();
    for (const s of shapes) for (const poly of s.mp) for (const ring of poly) for (let i = 0; i < ring.length - 1; i++) {
        const k = key(ring[i]);
        if (!uses.has(k)) uses.set(k, new Set());
        const u = uses.get(k);
        u.add(key(ring[(i + 1) % (ring.length - 1)]));
        u.add(key(ring[(i + ring.length - 2) % (ring.length - 1)]));
    }
    const owners = new Map();
    shapes.forEach((s, n) => { for (const poly of s.mp) for (const ring of poly) for (const p of ring) { const k = key(p); if (!owners.has(k)) owners.set(k, new Set()); owners.get(k).add(n); } });
    const node = (p, q) => {
        const k = key(p);
        if (uses.get(k).size > 2) return true;
        return owners.get(k).size !== owners.get(key(q)).size;     // общая граница начинается или кончается
    };
    for (const s of shapes) s.mp = s.mp.map(poly => poly.map(ring => {
        const n = ring.length - 1;
        if (n < 8) return ring;
        let start = 0;
        for (let i = 0; i < n; i++) if (node(ring[i], ring[(i + 1) % n])) { start = i; break; }
        const out = [];
        let arc = [ring[start]];
        const flush = () => {
            // одна и та же дуга с двух сторон идёт в разные стороны — упрощаем её всегда в одном направлении
            const flip = key(arc[0]) > key(arc[arc.length - 1]);
            const line = arc.length > 2 ? (flip ? simplify(arc.slice().reverse(), TOL).reverse() : simplify(arc, TOL)) : arc;
            out.push(...line.slice(0, -1));
        };
        const nodes = [];
        for (let i = 1; i <= n; i++) {
            const p = ring[(start + i) % n], q = ring[(start + i + 1) % n], o = ring[(start + i - 1 + n) % n];
            arc.push(p);
            if (i === n || node(p, q) || node(p, o)) { nodes.push(p); if (nodes.length === 1 && i === n) { const m = Math.floor(arc.length / 2); const whole = arc; arc = whole.slice(0, m + 1); flush(); arc = whole.slice(m); } flush(); arc = [p]; }
        }
        out.push(out[0]);
        return out.length >= 4 ? out : ring;
    }));
}

// Страны режем в нескольких процессах: каждая считается отдельно.
function shapesOf(ccs) {
    const byCc = loadRegions();
    const countries = source.load('10m', ISLAND_KM2, true);
    const admin = layer('admin_1_states_provinces');
    const out = [];
    for (const cc of ccs) {
        const country = countries.find(c => c.cc === cc), regions = byCc[cc];
        if (!country) { console.log(`  ${cc}: нет в 1:10m — останется как есть`); continue; }
        const old = regions.map(r => [r.id, G.polyAreaPx(ringsToMulti(r.rings))]);
        const hi = hiRegions(country, regions, adminShapes(cc, admin));
        for (const [id, area] of old) {
            const now = G.polyAreaPx(hi[id]);
            if (Math.abs(now - area) > area * 0.15) console.log(`  ${id}: площадь ${area.toFixed(2)} → ${now.toFixed(2)}`);
            out.push({ id, cc, mp: hi[id] });
        }
    }
    return out;
}

async function allShapes(ccs, weight) {
    if (!ccs.length) return [];
    const n = Math.max(1, Math.min(4, os.cpus().length - 1, ccs.length));
    const jobs = Array.from({ length: n }, () => ({ list: [], w: 0 }));
    for (const cc of ccs.slice().sort((a, b) => weight(b) - weight(a))) { const j = jobs.reduce((a, b) => (b.w < a.w ? b : a)); j.list.push(cc); j.w += weight(cc); }
    const parts = await Promise.all(jobs.map(j => new Promise((done, fail) => {
        const child = fork(__filename, ['--worker'], { serialization: 'advanced', execArgv: ['--max-old-space-size=4000'] });
        child.on('message', m => { done(m); child.kill(); });
        child.on('exit', code => { if (code) fail(new Error(`процесс завершился с кодом ${code}`)); });
        child.send(j.list);
    })));
    const byId = new Map(parts.flat().map(s => [s.id, s]));
    return [...byId.keys()].sort((a, b) => { const [p, i] = a.split('-'), [q, j] = b.split('-'); return p.localeCompare(q) || i - j; }).map(id => byId.get(id));
}

async function main() {
    const t0 = Date.now(), lap = msg => console.log(`  ${((Date.now() - t0) / 1000).toFixed(0)} с · ${msg}`);
    console.log('Подробные контуры стран (1:10m)…');
    const byCc = loadRegions();
    layer('admin_1_states_provinces');      // скачать до запуска процессов
    const ccs0 = Object.keys(byCc).filter(cc => !ONLY || ONLY.has(cc));
    const shapes = await allShapes(ccs0, cc => (byCc[cc].length + 1) * byCc[cc].reduce((s, r) => s + r.rings.reduce((n, q) => n + q.length, 0), 0));
    lap(`областей: ${shapes.length}`);
    simplifyShapes(shapes);
    const locator = new Locator(shapes);
    const borders = buildBorders(shapes, 0.004, 0.25);
    lap(`границ: ${borders.length}`);

    const D = Object.fromEntries(shapes.map(s => [s.id, { p: polyPath(s.mp.flat(), 0), u: '', w: '', l: '', m: '', s: '', t: '', a: [], c: [] }]));
    const line = (f, slot, tol = TOL, min = 0.05) => eachLine(f, pts => {
        if (crossesEdge(pts)) return;
        locator.split(simplify(pts, tol), (s, run) => {
            let len = 0;
            for (let i = 1; i < run.length; i++) len += Math.hypot(run[i][0] - run[i - 1][0], run[i][1] - run[i - 1][1]);
            if (len >= min) D[s.id][slot] += relPath(run, DIGITS) || '';
        });
    });
    for (const f of layer('roads')) {
        const p = f.properties;
        if (/ferry/i.test(p.type)) continue;
        const big = p.type === 'Major Highway' || p.type === 'Beltway' || p.type === 'Bypass' || p.expressway || p.scalerank <= 4;
        line(f, big ? 'm' : 's');
    }
    lap('дороги');
    for (const f of layer('railroads')) if (f.properties.featurecla === 'Railroad') line(f, 't', 0.015, 0.15);
    lap('железные дороги');
    for (const name of ['rivers_lake_centerlines', 'rivers_europe', 'rivers_north_america']) for (const f of layer(name)) if (f.properties.featurecla === 'River') line(f, 'w');
    for (const f of layer('lakes')) eachPoly(f, rings => { const s = locator.owner(rings[0]); if (s) D[s.id].l += polyPath(rings, TOL); });
    for (const f of layer('urban_areas')) eachPoly(f, rings => { const s = locator.owner(rings[0]); if (s) D[s.id].u += polyPath(rings, 0.008); });
    lap('реки, озёра, города');
    for (const f of layer('airports')) {
        const [x, y] = pt(f.geometry.coordinates), s = locator.at(x, y);
        if (s && /major|mid/.test(f.properties.type)) D[s.id].a.push([+x.toFixed(2), +y.toFixed(2), f.properties.name_ru || '']);
    }
    const towns = layer('populated_places').sort((a, b) => b.properties.POP_MAX - a.properties.POP_MAX);
    for (const f of towns) {
        const [x, y] = pt(f.geometry.coordinates), s = locator.at(x, y), p = f.properties;
        if (s && p.NAME_RU && !/historic|abandoned|station/i.test(p.FEATURECLA)) D[s.id].c.push([p.NAME_RU.replace(/ \(.*\)$/, ''), +x.toFixed(2), +y.toFixed(2), p.POP_MAX]);
    }

    fs.mkdirSync(OUT, { recursive: true });
    const index = {}, header = '// СГЕНЕРИРОВАНО tools/build_details.js — не редактировать вручную.\n';
    if (ONLY && fs.existsSync(path.join(DATA, 'DetailIndex.js'))) Object.assign(index, JSON.parse(fs.readFileSync(path.join(DATA, 'DetailIndex.js'), 'utf8').match(/= (\{.*\});/)[1]));
    let total = 0, biggest = ['', 0];
    const ccs = [...new Set(shapes.map(s => s.cc))];
    if (!ONLY) for (const f of fs.readdirSync(OUT)) if (!ccs.includes(f.split('.')[0])) fs.unlinkSync(path.join(OUT, f));
    for (const cc of ccs) {
        const list = shapes.filter(s => s.cc === cc).map(s => {
            const lines = borders.filter(b => b[0] === s.id).map(([a, b, pts]) => [a, b, relPath(pts, DIGITS)]).filter(b => b[2]);
            const region = Object.fromEntries(Object.entries({ ...D[s.id], b: lines }).filter(([, v]) => v.length));
            return { id: s.id, x: (G.bboxOf(s.mp)[0] + G.bboxOf(s.mp)[2]) / 2, text: `${JSON.stringify(s.id)}:${JSON.stringify(region)}` };
        });
        // большая страна — несколько файлов: области рядом лежат в одном
        const size = list.reduce((n, r) => n + r.text.length, 0), parts = Math.ceil(size / (PART_KB * 1024));
        if (parts > 1) list.sort((a, b) => a.x - b.x);
        const groups = [[]];
        let fill = 0;
        for (const r of list) {
            if (parts > 1 && fill && fill + r.text.length > (size / parts) * 1.1) { groups.push([]); fill = 0; }
            groups[groups.length - 1].push(r);
            fill += r.text.length;
        }
        for (const f of fs.readdirSync(OUT)) if (f.startsWith(`${cc}.`)) fs.unlinkSync(path.join(OUT, f));
        for (const k of Object.keys(index)) if (k === cc || k.startsWith(`${cc}.`)) delete index[k];
        groups.forEach((group, i) => {
            const name = groups.length > 1 ? `${cc}.${i + 1}` : cc;
            const text = `${header}MapDetail.add('${name}', {${group.map(r => r.text).join(',')}});\n`;
            fs.writeFileSync(path.join(OUT, `${name}.js`), text);
            index[name] = [crypto.createHash('sha1').update(text).digest('hex').slice(0, 8), ...(groups.length > 1 ? group.map(r => +r.id.split('-')[1]) : [])];
            total += text.length;
            if (text.length > biggest[1]) biggest = [name, text.length];
        });
    }
    fs.writeFileSync(path.join(DATA, 'DetailIndex.js'), `${header}// файл js/data/detail/XX.js → [метка версии, номера областей, если страна разделена]\nconst DetailIndex = ${JSON.stringify(Object.fromEntries(Object.entries(index).sort()))};\n`);

    // --- форма областей: площадь, центр тяжести и разброс — для наклона
    // подписей стран (MapEngine.axisOf) ---
    const shape = {};
    for (const list of Object.values(byCc)) for (const r of list) {
        let a = 0, mx = 0, my = 0, xx = 0, yy = 0, xy = 0;
        // заморские острова (Реюньон в составе Марселя) форму страны не задают
        const boxes = r.rings.map(ring => { let b = [1e9, 1e9, -1e9, -1e9]; for (const [x, y] of ring) b = [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)]; return b; });
        const main = boxes.reduce((m, b) => (b[2] - b[0]) * (b[3] - b[1]) > (m[2] - m[0]) * (m[3] - m[1]) ? b : m);
        const near = r.rings.filter((_, i) => Math.max(boxes[i][0] - main[2], main[0] - boxes[i][2], boxes[i][1] - main[3], main[1] - boxes[i][3]) < 8);
        for (const ring of near) for (let i = 0; i < ring.length - 1; i++) {
            const [x0, y0] = [ring[i][0] - r.x, ring[i][1] - r.y], [x1, y1] = [ring[i + 1][0] - r.x, ring[i + 1][1] - r.y], c = x0 * y1 - x1 * y0;
            a += c / 2; mx += (x0 + x1) * c / 6; my += (y0 + y1) * c / 6;
            xx += (x0 * x0 + x0 * x1 + x1 * x1) * c / 12; yy += (y0 * y0 + y0 * y1 + y1 * y1) * c / 12;
            xy += (x0 * y1 + 2 * x0 * y0 + 2 * x1 * y1 + x1 * y0) * c / 24;
        }
        if (!a) continue;
        const cx = mx / a, cy = my / a;
        shape[r.id] = [Math.abs(a), cx + r.x, cy + r.y, xx / a - cx * cx, yy / a - cy * cy, xy / a - cx * cy].map(v => +v.toFixed(2));
    }
    fs.writeFileSync(path.join(DATA, 'ShapesDB.js'), `${header}// область → [площадь, центр x, y, разброс xx, yy, xy] в единицах карты\nconst ShapesDB = ${JSON.stringify(shape)};\n`);

    // --- вода, видная издалека ---
    if (!ONLY || ONLY.has('water')) {
        // [x, y, ширина, высота, путь] — рамка, чтобы не рисовать то, что за краем экрана
        const row = (pts, d) => { const b = G.bboxOf([[pts]]); return [+b[0].toFixed(1), +b[1].toFixed(1), +(b[2] - b[0]).toFixed(1), +(b[3] - b[1]).toFixed(1), d]; };
        const lakes = [], rivers = [];
        for (const f of layer('lakes')) if (f.properties.scalerank <= 3) eachPoly(f, rings => { if (Math.abs(G.ringArea(rings[0])) > 0.12) lakes.push(row(rings[0], polyPath(rings.slice(0, 1), 0.03, 2))); });
        for (const f of layer('rivers_lake_centerlines')) if (f.properties.featurecla === 'River' && f.properties.scalerank <= 5) eachLine(f, pts => { const d = crossesEdge(pts) ? null : relPath(simplify(pts, 0.04), 2); if (d) rivers.push(row(pts, d)); });
        fs.writeFileSync(path.join(DATA, 'WaterDB.js'), `${header}// крупные озёра и реки — видны на любом приближении\nconst WaterDB = ${JSON.stringify({ lakes, rivers })};\n`);
        console.log(`  WaterDB: озёр ${lakes.length}, рек ${rivers.length}`);
    }
    lap(`стран: ${ccs.length}, всего ${(total / 1e6).toFixed(1)} МБ, крупнейший файл ${biggest[0]} — ${(biggest[1] / 1024).toFixed(0)} КБ`);
}

if (process.argv.includes('--worker')) process.on('message', ccs => process.send(shapesOf(ccs)));
else main();
