// =====================================================================
// ПОКАЗ ХОДА: что случилось за неделю — на карте, перед отчётом
//
// Движок записывает сцены (GameData.film), здесь они проигрываются за
// несколько секунд: ядерные удары → марши и походы → бои и захваты. Партия
// к этому моменту уже посчитана и сохранена, показ только рисует: его можно
// пропустить касанием или выключить во «Власти». Перед показом захваченным
// областям возвращаем цвет прежнего хозяина — новый появляется в момент боя.
// =====================================================================
class Replay {
    static KEY = 'politics-replay-off';
    static MOVES_MAX = 30;      // сколько отрядов и эскадр рисовать за раз
    static BATTLES_MAX = 14;    // боёв со вспышкой; остальные — сменой цвета
    static NUKES_MAX = 3;

    static enabled() {
        if (document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
        return Replay.wanted();
    }

    static wanted() { try { return localStorage.getItem(Replay.KEY) !== '1'; } catch (e) { return true; } }

    static toggle() {
        const off = Replay.wanted();
        try { off ? localStorage.setItem(Replay.KEY, '1') : localStorage.removeItem(Replay.KEY); } catch (e) { /* хранилище недоступно */ }
        return !off;
    }

    // Чужая далёкая смена хозяина — не повод задерживать отчёт.
    static worth(scenes, cc) { return !!scenes && scenes.some(s => s.t !== 'flip' || s.was === cc || s.by === cc); }

    constructor(map, data) {
        this.map = map;
        this.data = data;
        this.skipped = false;
        this.waiters = new Set();
        this.layer = document.getElementById('layer-replay');
        this.curtain = document.getElementById('replay-curtain');
    }

    skip() {
        this.skipped = true;
        for (const wake of [...this.waiters]) wake();
    }

    async play(scenes) {
        const of = t => scenes.filter(s => s.t === t);
        const battles = of('battle'), flips = of('flip');
        const onSkip = () => this.skip();
        this.curtain.hidden = false;
        this.curtain.addEventListener('click', onSkip);
        document.addEventListener('visibilitychange', onSkip);
        try {
            for (const s of [...battles.filter(b => b.won), ...flips]) this.paint(s.to, s.was);
            for (const s of of('nuke').slice(0, Replay.NUKES_MAX)) await this.nuke(s);
            const loud = battles.slice(0, Replay.BATTLES_MAX), sea = of('sea');
            const moves = [
                ...battles.flatMap(b => b.from.map(from => ({ cc: b.by && b.won ? b.by : this.owner(from), a: this.place(from), b: this.place(b.to), icon: '⚔' }))),
                ...of('sail').map(s => ({ cc: s.cc, a: this.sea(s.from), b: this.sea(s.to), icon: '⛴' })),
                ...of('march').map(s => ({ cc: s.cc, a: this.place(s.from), b: this.place(s.to), icon: '➤' })),
            ].filter(m => m.a && m.b).slice(0, Replay.MOVES_MAX);
            const mine = flips.filter(f => [f.was, f.by].includes(this.data.playerCountry));
            const points = [...moves.flatMap(m => [m.a, m.b]), ...sea.map(s => this.sea(s.zone)), ...loud.map(b => this.place(b.to)), ...mine.map(f => this.place(f.to))].filter(Boolean);
            if (points.length) await this.look(points);
            if (moves.length) await this.march(moves);
            const hits = [...sea.map(s => () => this.clash(this.sea(s.zone), null, '')),
                ...battles.map((b, i) => () => this.clash(i < loud.length ? this.place(b.to) : null, b.won ? b : null, this.verdict(b)))];
            await Promise.all(hits.map((hit, i) => this.wait(Math.min(i * 140, 1400)).then(hit)));
            for (const f of flips) this.paint(f.to, f.by, true);
            if (mine.length || hits.length) await this.wait(450);
        } finally {
            document.removeEventListener('visibilitychange', onSkip);
            this.curtain.removeEventListener('click', onSkip);
            this.curtain.hidden = true;
            this.layer.innerHTML = '';
            for (const path of this.map.paths.values()) path.classList.remove('recolor');
        }
    }

    // --- где что стоит --------------------------------------------------------
    place(id) { const r = this.data.getRegion(id); return r ? { x: r.lx, y: r.ly } : null; }
    sea(zone) { const z = Navy.zones()[zone]; return z ? { x: z.x, y: z.y } : null; }
    owner(id) { const r = this.data.getRegion(id); return r ? r.owner : null; }
    color(cc) { return this.data.countries[cc]?.color || '#eceef1'; }

    verdict(b) {
        const me = this.data.playerCountry, attack = b.coalition.includes(me);
        if (attack) return b.won ? 'Захвачено' : 'Отбито';
        if (b.was === me) return b.won ? 'Потеряно' : 'Удержали';
        return '';
    }

    paint(id, cc, smooth = false) {
        const path = this.map.paths.get(id);
        if (!path || !this.data.countries[cc]) return;
        path.classList.toggle('recolor', smooth);
        path.dataset.country = cc;      // refreshColors после показа вернёт настоящего хозяина
        path.style.fill = path.style.stroke = this.color(cc);
    }

    // --- время: всё ждёт через эти две, поэтому пропуск мгновенный -------------
    wait(ms) {
        if (this.skipped) return Promise.resolve();
        return new Promise(resolve => {
            const wake = () => { clearTimeout(timer); this.waiters.delete(wake); resolve(); };
            const timer = setTimeout(wake, ms);
            this.waiters.add(wake);
        });
    }

    async tween(ms, draw) {
        const start = performance.now();
        let live = true;
        const step = now => { if (!live) return; draw(Math.min(1, Math.max(0, (now - start) / ms))); requestAnimationFrame(step); };
        requestAnimationFrame(step);
        await this.wait(ms);
        live = false;
        draw(1);
    }

    // Камера: все точки сцены на экране, но не ближе области и не дальше мира.
    async look(points) {
        const xs = points.map(p => p.x), ys = points.map(p => p.y), map = this.map;
        const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
        map.measure();
        const width = Math.max((maxX - minX) * 1.5, (maxY - minY) * 1.8 * map.rect.width / map.rect.height, map.minView * 3);
        map.flyTo({ x: (minX + maxX) / 2, y: (minY + maxY) / 2 }, map.clampScale(map.rect.width / (width * map.baseScale)), 450);
        await this.wait(480);
    }

    add(cls, html, at) {
        const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
        g.setAttribute('class', cls);
        g.innerHTML = `<g class="badge-inner">${html}</g>`;
        if (at) g.setAttribute('transform', `translate(${at.x},${at.y})`);
        this.layer.appendChild(g);
        return g;
    }

    async march(moves) {
        const tokens = moves.map(m => {
            const arc = MapEngine.arc(m.a, MapEngine.nearCopy(m.a, m.b));
            return { arc, el: this.add('replay-token', `<circle r="14" fill="${this.color(m.cc)}"/><text>${m.icon}</text>`, m.a) };
        });
        await this.tween(900, t => {
            const e = t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2;
            for (const { arc, el } of tokens) { const p = arc(e); el.setAttribute('transform', `translate(${p.x.toFixed(3)},${p.y.toFixed(3)})`); }
        });
        for (const { el } of tokens) el.remove();
    }

    // Бой: вспышка, при захвате — новый цвет области и подпись для своих.
    async clash(at, won, label) {
        if (won) this.paint(won.to, won.by, true);
        if (!at) return;
        const el = this.add('replay-clash', `<circle class="ring" r="10"/><circle class="core" r="10"/>${label ? `<text y="-24">${label}</text>` : ''}`, at);
        const ring = el.querySelector('.ring'), core = el.querySelector('.core');
        await this.tween(label ? 950 : 650, t => {
            ring.setAttribute('r', 6 + 26 * t); ring.style.opacity = 1 - t;
            core.setAttribute('r', 4 + 11 * Math.sin(Math.min(1, t * 1.6) * Math.PI)); core.style.opacity = 1 - t;
        });
        el.remove();
    }

    async nuke(s) {
        const at = this.place(s.to);
        if (!at) return;
        await this.look([at]);
        const big = s.kind === 'hydrogen' ? 1.5 : 1;
        const el = this.add('replay-nuke', '<circle class="ring"/><circle class="ball"/><circle class="core"/><text class="sign" y="1">☢</text>', at);
        const [ring, ball, core] = el.querySelectorAll('circle'), sign = el.querySelector('.sign');
        await this.tween(1500, t => {
            const grow = 1 - (1 - t) ** 3;
            ring.setAttribute('r', 130 * big * grow); ring.style.opacity = 1 - t;
            ball.setAttribute('r', 58 * big * grow); ball.style.opacity = Math.max(0, 0.9 - t);
            core.setAttribute('r', 40 * big * Math.min(1, t * 6)); core.style.opacity = Math.max(0, 1 - t * 2.2);
            sign.style.opacity = t < 0.35 ? 0 : Math.min(1, (t - 0.35) * 4);
        });
        await this.wait(250);
        el.remove();
    }
}
