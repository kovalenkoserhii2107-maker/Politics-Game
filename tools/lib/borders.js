'use strict';
const G = require('./geo');

// Общие участки границы соседних областей: по ним игра рисует линию между
// государствами — там, где у соседних областей разные владельцы. Иначе на
// общем плане страны разделяет только разница цветов, и граница сливается.
// BORDER_EPS, px: вершина ближе к контуру соседа — на общей границе

function buildBorders(regions, BORDER_EPS = 0.15, BORDER_CELL = 0.5) {
    const grid = new Map();
    const cellKey = (x, y) => `${Math.floor(x / BORDER_CELL)},${Math.floor(y / BORDER_CELL)}`;
    regions.forEach((r, i) => {
        for (const poly of r.mp) for (const ring of poly) {
            for (let k = 0; k < ring.length - 1; k++) {
                const [ax, ay] = ring[k], [bx, by] = ring[k + 1];
                const x1 = Math.floor((Math.min(ax, bx) - BORDER_EPS) / BORDER_CELL), x2 = Math.floor((Math.max(ax, bx) + BORDER_EPS) / BORDER_CELL);
                const y1 = Math.floor((Math.min(ay, by) - BORDER_EPS) / BORDER_CELL), y2 = Math.floor((Math.max(ay, by) + BORDER_EPS) / BORDER_CELL);
                for (let x = x1; x <= x2; x++) for (let y = y1; y <= y2; y++) {
                    const key = `${x},${y}`;
                    let bucket = grid.get(key);
                    if (!bucket) grid.set(key, bucket = []);
                    bucket.push([ax, ay, bx, by, i]);
                }
            }
        }
    });
    const eps2 = BORDER_EPS * BORDER_EPS;
    const near = (i, [x, y]) => {
        const out = new Set();
        for (const [ax, ay, bx, by, j] of grid.get(cellKey(x, y)) || []) {
            if (j > i && !out.has(j) && G.segDist2(x, y, ax, ay, bx, by) < eps2) out.add(j);
        }
        return out;
    };

    const borders = [];
    regions.forEach((r, i) => {
        for (const poly of r.mp) for (const ring of poly) {
            const n = ring.length - 1;
            const sets = [];
            const all = new Set();
            for (let k = 0; k < n; k++) { sets.push(near(i, ring[k])); for (const j of sets[k]) all.add(j); }
            for (const j of all) {
                // участки подряд идущих вершин рядом с соседом j; кольцо замкнуто
                const on = sets.map(s => s.has(j));
                if (on.every(Boolean)) { borders.push([r.id, regions[j].id, ring.slice()]); continue; }
                const start = on.findIndex(v => !v);
                let run = [];
                for (let s = 1; s <= n; s++) {
                    const k = (start + s) % n;
                    if (on[k]) run.push(ring[k]);
                    if (!on[k] || s === n) {
                        if (run.length >= 2) borders.push([r.id, regions[j].id, run]);
                        run = [];
                    }
                }
            }
        }
    });
    return borders;
}

// Ломаная в относительных координатах: короче абсолютных почти вдвое.
// digits — знаков после запятой (1 единица карты ≈ 48 км у экватора).
function relPath(pts, digits = 2, close = false) {
    const m = 10 ** digits;
    let px = Math.round(pts[0][0] * m), py = Math.round(pts[0][1] * m);
    const d = `M${(px / m).toFixed(digits)},${(py / m).toFixed(digits)}l`;
    const steps = [];
    for (let k = 1; k < pts.length; k++) {
        const x = Math.round(pts[k][0] * m), y = Math.round(pts[k][1] * m);
        if (x === px && y === py) continue;
        steps.push(`${((x - px) / m)},${((y - py) / m)}`.replace(/(^|,)(-?)0\./g, '$1$2.'));
        px = x; py = y;
    }
    return steps.length ? d + steps.join(' ').replace(/ -/g, '-') + (close ? 'z' : '') : null;
}

module.exports = { buildBorders, relPath };
