// =====================================================================
// НАВИГАЦИЯ
//
// Советник — полоска под верхней панелью: что требует внимания прямо
// сейчас. Касание ведёт на место, повторное — к следующему такому же.
// Поиск — страна, область, город или море, с перелётом туда.
// Листание — стрелки в шапке карточки по своим областям.
// «Назад» телефона закрывает окно или карточку, а не игру.
// =====================================================================
class Nav {
    constructor(game) {
        this.game = game;
        this.cursor = {};           // какую по счёту область показали по каждому совету
        this.strip = document.getElementById('advisor');
        this.strip.addEventListener('click', e => {
            const chip = e.target.closest('[data-tip]');
            if (chip) this.follow(chip.dataset.tip);
        });
        // приказ меняет и план, и верхнюю панель — советы пересчитываем один раз
        const later = () => { this.frame = this.frame || requestAnimationFrame(() => { this.frame = null; this.refresh(); }); };
        document.addEventListener('ordersChanged', later);
        document.addEventListener('stateShown', later);
        later();

        document.getElementById('search-btn').addEventListener('click', () => this.openSearch());
        document.getElementById('search-input').addEventListener('input', () => this.renderSearch());
        document.getElementById('search-form').addEventListener('submit', e => {
            e.preventDefault();
            document.querySelector('#search-results [data-go]')?.click();
        });
        document.getElementById('search-results').addEventListener('click', e => {
            const row = e.target.closest('[data-go]');
            if (!row) return;
            document.activeElement?.blur();     // убрать клавиатуру до перелёта
            game.ui.hideModal('search-modal');
            this.go(row.dataset.go, row.dataset.id);
        });
        document.getElementById('panel-prev').addEventListener('click', () => this.page(-1));
        document.getElementById('panel-next').addEventListener('click', () => this.page(1));
        document.addEventListener('keydown', e => {
            if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.('input, select, textarea') || document.querySelector('.modal.active')) return;
            if (e.key === '/') { e.preventDefault(); this.openSearch(); }
            else if (e.key === 'ArrowLeft') this.page(-1);
            else if (e.key === 'ArrowRight') this.page(1);
        });
        this.initBack();
    }

    // --- переходы --------------------------------------------------------------
    // Сначала карточка, потом перелёт: точка встаёт в центр видимой части.
    go(kind, id) {
        const { game } = this, d = game.data;
        game.cancelTargeting();
        if (kind === 'country') { if (d.regionsByCountry[id]?.length) { game.showCountry(id); game.map.focusCountry(id); } }
        else if (kind === 'sea') { game.showSea(id); game.map.focusSeas([id]); }
        else if (d.regions[id]) { game.showRegion(id); game.map.focusRegion(id); }
    }

    // Свои области по кругу: столица, дальше по населению.
    order() {
        const d = this.game.data, capital = d.countries[d.playerCountry].capital;
        return d.getCountryRegions(d.playerCountry).slice()
            .sort((a, b) => (b.id === capital) - (a.id === capital) || b.population - a.population).map(r => r.id);
    }

    page(step) {
        const list = this.order(), at = list.indexOf(this.game.panelRegion);
        if (at < 0 || list.length < 2 || this.game.armyAction.active) return;
        const id = list[(at + step + list.length) % list.length];
        this.game.showRegion(id);
        const r = this.game.data.regions[id];
        // масштаб не трогаем: листая, человек сравнивает соседние области
        this.game.map.flyTo({ x: r.lx, y: r.ly }, this.game.map.scale, 300);
    }

    // --- советник ----------------------------------------------------------------
    tips() {
        const d = this.game.data, me = d.playerCountry, c = d.countries[me], ui = this.game.ui;
        const own = d.getCountryRegions(me), out = [];
        const add = (key, icon, text, act, tone = '') => out.push({ key, icon, text, tone, ...act });
        if (!c.alive || d.gameOver || !own.length) return out;

        const revolts = own.filter(r => d.revolts[r.id]).map(r => r.id);
        if (revolts.length) add('revolt', '🔥', revolts.length > 1 ? `Восстания: ${revolts.length}` : `Восстание: ${d.regions[revolts[0]].name}`, { regions: revolts }, 'bad');
        const unrest = own.filter(r => !d.revolts[r.id] && (r.unrest || 0) >= REVOLT.WARN).map(r => r.id);
        if (unrest.length) add('unrest', '⚠️', `Недовольство: ${unrest.length} обл.`, { regions: unrest }, 'warn');

        const balance = d.countryBalance(me), net = balance.income - balance.expense;
        if (c.money < 0) add('money', '💸', 'Казна в минусе', { open: 'finance' }, 'bad');
        else if (net < 0 && c.money < -net * 4) add('money', '💸', `Денег на ${Math.floor(c.money / -net)} ход.`, { open: 'finance' }, 'warn');

        const strikes = [];
        if (d.enemiesOf(me).length) for (const r of own) {
            const have = d.getAvailableArmy(r.id);
            if (!Object.values(have).some(n => n > 0)) continue;
            // цели, куда уже отправлен удар, не советуем
            const best = Math.max(0, ...d.getValidAttackTargets(r.id).filter(id => d.isAtWar(me, d.regions[id].owner) && this.known(d.regions[id]) && !d.orders.attacks.some(o => o.country === me && o.to === id))
                .map(id => d.strikeEstimate(id, have, r.id).ratio));
            if (best >= 1.15) strikes.push({ id: r.id, best });
        }
        if (strikes.length) add('strike', '⚔️', `Можно ударить: ${strikes.length}`, { regions: strikes.sort((a, b) => b.best - a.best).map(s => s.id) }, 'warn');

        if (!c.research && Object.keys(TECH_TREE).some(id => Tech.canStart(c, id))) add('science', '🔬', 'Наука простаивает', { open: 'science' });
        if (d.enemiesOf(me).length && !Generals.list(d, me).length && c.influence >= GENERALS.INFLUENCE && c.money >= Generals.cost(d, me)) add('general', '🎖️', 'Назначить генерала', { open: 'generals' });
        const build = ui.bulkBuildPlan(d).length;
        if (build) add('build', '🏗️', `Можно строить: ${build}`, { open: 'regions' });
        return out;
    }

    // Советуем удар только туда, где гарнизон игроку виден.
    known(region) {
        const d = this.game.data;
        return (region.reconActiveUntil && region.reconActiveUntil >= d.currentDate) || Navy.watched(d, d.playerCountry).has(region.id);
    }

    refresh() {
        const list = this.list = this.tips();
        const html = RulerUI.chip(this.game.data, s => this.game.ui.escape(s)) + list.map(t => `<button type="button" class="tip ${t.tone}" data-tip="${t.key}"><span>${t.icon}</span>${this.game.ui.escape(t.text)}</button>`).join('');
        if (this.shown === html) return;
        this.shown = html;
        this.strip.innerHTML = html;
        this.strip.hidden = !html;
    }

    follow(key) {
        if (key === 'ruler') { this.game.openWindow('ruler-modal'); return; }
        const tip = (this.list || []).find(t => t.key === key), { game } = this;
        if (!tip) return;
        if (tip.regions) {
            const i = this.cursor[key] = ((this.cursor[key] ?? -1) + 1) % tip.regions.length;
            this.go('region', tip.regions[i]);
            return;
        }
        game.openWindow(`${tip.open === 'regions' || tip.open === 'finance' || tip.open === 'science' || tip.open === 'generals' ? tip.open : 'gov'}-modal`);
    }

    // --- поиск ---------------------------------------------------------------------
    openSearch() {
        const input = document.getElementById('search-input');
        input.value = '';
        this.index = null;
        this.renderSearch();
        this.game.ui.showModal('search-modal');
        input.focus();
    }

    static norm(s) { return String(s).toLowerCase().replace(/ё/g, 'е').trim(); }

    buildIndex() {
        const d = this.game.data, rows = [];
        // при равном совпадении сначала своё, потом соседи и враги, потом остальной мир
        const near = new Set([...d.neighbourCountries(d.playerCountry), ...d.enemiesOf(d.playerCountry)]);
        const close = cc => (cc === d.playerCountry ? 0 : near.has(cc) ? 1 : 2);
        const put = (go, id, icon, name, sub, rank, cc) => rows.push({ go, id, icon, name, sub, rank, close: cc ? close(cc) : 2, key: Nav.norm(name) });
        for (const c of Object.values(d.countries)) if (c.alive && d.regionsByCountry[c.id].length) put('country', c.id, '🏳️', c.name, `страна · ${d.regionsByCountry[c.id].length} обл.`, 0, c.id);
        for (const r of Object.values(d.regions)) put('region', r.id, '📍', r.name, d.countries[r.owner].name, 1, r.owner);
        for (const city of CitiesDB) if (d.regions[city.regionId] && d.regions[city.regionId].name !== city.name) put('region', city.regionId, city.isCapital ? '🏛️' : '🏙️', city.name, `город · ${d.regions[city.regionId].name}`, 2, d.regions[city.regionId].owner);
        for (const [id, z] of Object.entries(Navy.zones())) put('sea', id, '🌊', z.name, 'море', 3);
        return rows;
    }

    // Без запроса — куда чаще всего надо: столица, войны, союзники, флот.
    quick() {
        const d = this.game.data, me = d.playerCountry, rows = [];
        const country = (cc, icon, sub) => rows.push({ go: 'country', id: cc, icon, name: d.countries[cc].name, sub });
        const capital = d.regions[d.countries[me].capital];
        if (capital && capital.owner === me) rows.push({ go: 'region', id: capital.id, icon: '🏛️', name: capital.name, sub: 'моя столица' });
        country(me, '🏠', 'моя страна');
        for (const cc of d.enemiesOf(me)) country(cc, '⚔️', 'идёт война');
        for (const cc of Diplomacy.allies(d, me)) country(cc, '🛡️', 'союзник');
        for (const g of Generals.list(d, me)) rows.push({ go: 'region', id: g.region, icon: '🎖️', name: `«${g.name}»`, sub: `генерал · ${d.regions[g.region].name}` });
        for (const f of Navy.fleets(d, me)) rows.push({ go: 'sea', id: f.zone, icon: '⛴️', name: Navy.zones()[f.zone].name, sub: 'мой флот' });
        for (const cc of d.neighbourCountries(me)) if (!d.isAtWar(me, cc) && !Diplomacy.isAllied(d, me, cc) && d.countries[cc].playable) country(cc, '🏳️', 'сосед');
        return rows.slice(0, 24);
    }

    renderSearch() {
        const q = Nav.norm(document.getElementById('search-input').value);
        const box = document.getElementById('search-results'), esc = s => this.game.ui.escape(s);
        let rows;
        if (!q) rows = this.quick();
        else {
            this.index = this.index || this.buildIndex();
            const place = r => (r.key === q ? 0 : r.key.startsWith(q) ? 1 : r.key.includes(' ' + q) ? 2 : r.key.includes(q) ? 3 : 9);
            rows = this.index.map(r => ({ r, p: place(r) })).filter(x => x.p < 9)
                .sort((a, b) => a.p - b.p || a.r.close - b.r.close || a.r.rank - b.r.rank || a.r.name.length - b.r.name.length).slice(0, 30).map(x => x.r);
        }
        box.innerHTML = rows.length
            ? rows.map(r => `<button type="button" class="search-row" data-go="${r.go}" data-id="${r.id}"><span class="sr-icon">${r.icon}</span><span class="sr-text"><b>${esc(r.name)}</b><small>${esc(r.sub)}</small></span></button>`).join('')
            : '<p class="hint">Ничего не нашлось. Попробуйте начало названия.</p>';
        box.scrollTop = 0;
    }

    // --- «Назад» браузера и телефона ----------------------------------------------------
    // Одна лишняя запись в истории: «Назад» съедает её, мы закрываем верхнее
    // окно и кладём запись снова. Закрывать нечего — предупреждаем и отпускаем.
    initBack() {
        const arm = () => { this.armed = true; history.pushState({ politics: 1 }, ''); };
        arm();
        window.addEventListener('popstate', () => {
            this.armed = false;
            if (this.back()) arm();
            else this.game.ui.toast('Ещё раз «Назад» — выйти из игры. Партия сохранена.');
        });
        document.addEventListener('click', () => { if (!this.armed) arm(); });
    }

    // Закрыть верхнее. false — закрывать нечего.
    back() {
        const { game } = this, ui = game.ui;
        if (game.loop.replay) { game.loop.replay.skip(); return true; }
        const modal = [...document.querySelectorAll('.modal.active')].pop();
        if (modal) {
            if (modal.id === 'summary-modal') ui.closeSummary();
            else if (modal.id === 'trade-modal') document.getElementById('close-trade-btn').click();
            // решение и конец партии ждут ответа — их «Назад» не закрывает
            else if (!['decision-modal', 'gameover-modal', 'scene-modal', 'setup-modal'].includes(modal.id)) ui.modalBack(modal.id);
            return true;
        }
        if (!document.getElementById('hotseat-screen').hidden) return true;
        if (game.armyAction.active || game.fleetPick) { game.cancelTargeting(); return true; }
        if (ui.panel.classList.contains('active')) { game.panelBack(); return true; }
        return false;
    }
}
