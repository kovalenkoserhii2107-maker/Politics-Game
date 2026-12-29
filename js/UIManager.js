// =====================================================================
// ИНТЕРФЕЙС: панели, модальные окна, план хода
//
// UIManager только рисует. Что делать по нажатию, решает GameCore — кнопки
// действий несут data-action, клики ловит один делегированный слушатель.
// =====================================================================
class UIManager {
    // Окна, между которыми можно ходить «назад».
    static WINDOWS = {
        'gov-modal': 'Власть', 'diplo-modal': 'Дипломатия', 'finance-modal': 'Финансы', 'campaign-modal': 'Задания', 'fleet-modal': 'Флот',
        'regions-modal': 'Области', 'science-modal': 'Наука', 'grand-modal': 'Проекты', 'straits-modal': 'Проливы', 'generals-modal': 'Генералы', 'ruler-modal': 'Правитель',
        'history-modal': 'Журнал', 'stats-modal': 'Графики',
    };

    constructor() {
        this.modalParent = {};      // окно → из какого его открыли
        this.justHidden = null;
        this.panel = document.getElementById('side-panel');
        this.badge = document.getElementById('panel-badge');
        this.zoomIndicator = document.getElementById('zoom-mode');
        this.toastEl = document.getElementById('toast');

        const bind = (id, handler) => {
            const el = document.getElementById(id);
            if (el) el.addEventListener('click', handler);
        };
        bind('close-panel-btn', () => this.closePanel());
        // карточку пролистали — в закреплённой шапке появляется название
        this.panel.addEventListener('scroll', () => this.syncPanelHead(), { passive: true });
        bind('close-campaign-btn', () => this.hideModal('campaign-modal'));
        bind('close-stats-btn', () => this.hideModal('stats-modal'));
        bind('close-regions-btn', () => this.hideModal('regions-modal'));
        bind('close-gov-btn', () => this.hideModal('gov-modal'));
        bind('close-finance-btn', () => this.hideModal('finance-modal'));
        bind('close-straits-btn', () => this.hideModal('straits-modal'));
        bind('close-grand-btn', () => this.hideModal('grand-modal'));
        bind('close-fleet-btn', () => this.hideModal('fleet-modal'));
        bind('close-history-btn', () => this.hideModal('history-modal'));
        bind('close-diplo-btn', () => this.hideModal('diplo-modal'));
        bind('close-science-btn', () => this.hideModal('science-modal'));
        bind('close-generals-btn', () => this.hideModal('generals-modal'));
        bind('close-search-btn', () => this.hideModal('search-modal'));
        bind('close-summary-btn', () => this.closeSummary());

        for (const id of ['history-modal', 'gov-modal', 'finance-modal', 'straits-modal', 'grand-modal', 'fleet-modal', 'diplo-modal', 'campaign-modal', 'science-modal', 'chat-modal', 'stats-modal', 'regions-modal', 'generals-modal', 'search-modal']) {
            const modal = document.getElementById(id);
            if (modal) modal.addEventListener('click', e => { if (e.target === modal) this.hideModal(id); });
        }
        const summary = document.getElementById('summary-modal');
        summary.addEventListener('click', e => { if (e.target === summary) this.closeSummary(); });

        document.addEventListener('keydown', e => {
            const modal = document.querySelector('.modal.active');
            if (!modal) return;
            if (e.key === 'Escape') {
                e.stopImmediatePropagation();
                if (modal.id === 'summary-modal') this.closeSummary();
                else if (!['decision-modal', 'gameover-modal', 'scene-modal', 'setup-modal'].includes(modal.id)) this.hideModal(modal.id);
            }
            if (e.key === 'Tab') {
                const targets = [...modal.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), summary')].filter(el => el.getClientRects().length);
                const first = targets[0], last = targets[targets.length - 1];
                if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
                else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
            }
        });
        // раскрытые блоки карточки остаются раскрытыми при листании областей
        this.openBlocks = new Set();
        this.panel.addEventListener('toggle', e => {
            const key = e.target.dataset?.block;
            if (key && e.target.isConnected) this.openBlocks[e.target.open ? 'add' : 'delete'](key);
        }, true);
        this.initSheetSwipe();
        this.initOrdersToggle();
    }

    // --- мелочи ----------------------------------------------------------
    formatNumber(num) {
        if (!Number.isFinite(num)) return '∞';
        const sign = num < 0 ? '−' : '';
        const abs = Math.abs(num);
        if (abs >= 1e12) return sign + (abs / 1e12).toFixed(2) + 'T';
        if (abs >= 1e9) return sign + (abs / 1e9).toFixed(2) + 'B';
        if (abs >= 1e6) return sign + (abs / 1e6).toFixed(2) + 'M';
        if (abs >= 1e3) return sign + (abs / 1e3).toFixed(1) + 'K';
        return sign + Math.floor(abs);
    }

    money(num) { return (num < 0 ? '−$' : '$') + this.formatNumber(Math.abs(num)); }

    escape(text) {
        return String(text).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
    }

    toast(message) {
        if (!this.toastEl) return;
        this.toastEl.textContent = message;
        this.toastEl.classList.add('visible');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => this.toastEl.classList.remove('visible'), 2600);
    }

    hideToast() { if (this.toastEl) this.toastEl.classList.remove('visible'); }

    // Короткая вибрация на Android — чтобы нажатие ощущалось.
    haptic(ms = 12) {
        try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e) { /* нет — и не надо */ }
    }

    flashZoomIndicator() {
        const el = document.getElementById('zoom-indicator');
        if (!el) return;
        el.classList.add('visible');
        clearTimeout(this.zoomTimer);
        this.zoomTimer = setTimeout(() => el.classList.remove('visible'), 1800);
    }

    updateZoomMode(isRegional) {
        if (!this.zoomIndicator) return;
        this.zoomIndicator.textContent = isRegional ? 'Региональное (области)' : 'Глобальное (страны)';
        this.zoomIndicator.style.color = isRegional ? 'var(--ui-accent)' : 'var(--ui-accent-country)';
    }

    syncModalAccess() {
        const active = !!document.querySelector('.modal.active');
        for (const id of ['top-bar', 'map-controls', 'side-panel', 'target-banner']) document.getElementById(id).inert = active;
    }

    showModal(id) {
        const el = document.getElementById(id);
        if (!el) return;
        // окно открыли из другого окна — в шапке появится «назад» к нему
        if (!el.classList.contains('active')) {
            const from = this.justHidden || document.querySelector('.modal.active')?.id;
            if (!this.restoring) {
                if (from && from !== id && UIManager.WINDOWS[from] && UIManager.WINDOWS[id]) this.modalParent[id] = from;
                else delete this.modalParent[id];
            }
            this.syncBack(id);
        }
        this.modalFocus = document.activeElement;
        el.classList.add('active');
        el.setAttribute('role', 'dialog');
        el.setAttribute('aria-modal', 'true');
        this.syncModalAccess();
        el.querySelector('button:not(:disabled), select:not(:disabled), input')?.focus({ preventScroll: true });
    }

    hideModal(id) {
        const el = document.getElementById(id);
        if (el && el.classList.contains('active')) {
            el.classList.remove('active');
            // одно окно сменяет другое в том же обработчике — запомним, какое
            this.justHidden = id;
            setTimeout(() => { if (this.justHidden === id) this.justHidden = null; }, 0);
        }
        this.syncModalAccess();
        if (!document.querySelector('.modal.active') && this.modalFocus?.isConnected) this.modalFocus.focus({ preventScroll: true });
    }

    syncBack(id) {
        const header = document.querySelector(`#${id} .modal-header`), parent = this.modalParent[id];
        let btn = header?.querySelector('.back-btn');
        if (!parent) { btn?.remove(); return; }
        if (!btn) {
            btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'back-btn';
            btn.addEventListener('click', () => this.modalBack(id));
            header.prepend(btn);
        }
        btn.textContent = `‹ ${UIManager.WINDOWS[parent]}`;
        btn.setAttribute('aria-label', `Назад: ${UIManager.WINDOWS[parent]}`);
    }

    // Закрыть окно; если его открыли из другого — вернуться туда.
    modalBack(id) {
        const parent = this.modalParent[id];
        this.hideModal(id);
        this.justHidden = null;
        if (!parent || !this.onReopen) return;
        delete this.modalParent[id];
        this.restoring = true;
        try { this.onReopen(parent); } finally { this.restoring = false; }
    }

    showTargetBanner(text) {
        document.getElementById('target-text').textContent = text;
        document.getElementById('target-banner').classList.add('visible');
    }

    hideTargetBanner() { document.getElementById('target-banner').classList.remove('visible'); }

    // --- шторка на телефоне: смахнуть вниз, чтобы закрыть ------------------
    initSheetSwipe() {
        const handle = document.getElementById('sheet-handle');
        if (!handle) return;
        let startY = null;
        const start = y => { startY = y; this.panel.style.transition = 'none'; };
        const move = y => {
            if (startY === null) return;
            const dy = Math.max(0, y - startY);
            this.panel.style.transform = `translateY(${dy}px)`;
        };
        const end = y => {
            if (startY === null) return;
            const dy = y - startY;
            startY = null;
            this.panel.style.transition = '';
            this.panel.style.transform = '';
            if (dy > 80) this.closePanel();
        };
        handle.addEventListener('touchstart', e => start(e.touches[0].clientY), { passive: true });
        handle.addEventListener('touchmove', e => move(e.touches[0].clientY), { passive: true });
        handle.addEventListener('touchend', e => end(e.changedTouches[0].clientY));
        handle.addEventListener('click', () => this.closePanel());
    }

    initOrdersToggle() {
        const toggle = document.getElementById('orders-toggle');
        if (!toggle) return;
        toggle.addEventListener('click', () => document.getElementById('orders-panel').classList.toggle('collapsed'));
    }

    // --- общие куски карточек ------------------------------------------------
    // Население и производство за ход. У страны — ещё и сколько нужно:
    // сразу видно, чем она торгует, а что докупает.
    fillEconomy(data, target) {
        const set = (id, value, sub, cls = '') => {
            const el = document.getElementById(id);
            el.innerHTML = `${value}${sub ? `<small class="${cls}">${sub}</small>` : ''}`;
        };
        const n = v => (v >= 100 ? Math.round(v) : Math.round(v * 10) / 10).toLocaleString('ru-RU');
        if (target.countryId) {
            const f = Economy.flows(data, target.countryId);
            set('panel-pop', this.formatNumber(f.popM * 1e6));
            for (const [key, id] of [['food', 'panel-food'], ['energy', 'panel-energy'], ['goods', 'panel-goods']]) {
                const net = f[key].prod - f[key].need;
                set(id, n(f[key].prod), `${net >= 0 ? 'излишек +' : 'нехватка −'}${n(Math.abs(net))}`, net >= 0 ? 'pos' : 'neg');
            }
        } else {
            const out = Economy.regionOutput(data, target.region);
            set('panel-pop', this.formatNumber(target.region.population));
            set('panel-food', n(out.food), 'в ход');
            set('panel-energy', n(out.energy), 'в ход');
            set('panel-goods', n(out.goods), 'в ход');
        }
    }

    tag(text, kind = '') { return `<span class="tag ${kind}">${text}</span>`; }

    relationTag(data, countryId) {
        const player = data.playerCountry;
        if (countryId === player) return this.tag('Ваша страна', 'own');
        if (data.isAtWar(player, countryId)) return this.tag('⚔️ Война', 'war');
        const truce = data.truceLeft(player, countryId);
        if (truce) return this.tag(`🕊️ Перемирие ${truce} ход.`, 'truce');
        return this.tag('Мир', 'peace');
    }

    powerBlock(label, value) {
        return `
        <div class="info-grid power-grid">
            <div class="info-box power-box">
                <div class="label">⚔️ ${label}</div>
                <div class="val">${this.formatNumber(value)}</div>
            </div>
        </div>`;
    }

    armyList(army, title, showZeros) {
        let rows = '';
        for (const unitId of Object.keys(UnitsDB)) {
            const count = (army && army[unitId]) || 0;
            // нули — только у базовых родов войск, новые показываем, когда они есть
            if (!count && (!showZeros || UnitsDB[unitId].requires)) continue;
            const unit = UnitsDB[unitId];
            rows += `
                <div class="army-list-item">
                    <span class="unit-name"><span class="unit-icon">${unit.icon}</span>${unit.name}</span>
                    <span class="unit-count">${this.formatNumber(count)}</span>
                </div>`;
        }
        if (!rows) rows = '<div class="muted">Войск нет</div>';
        return `<h3 class="section-title">${title}</h3><div class="army-list">${rows}</div>`;
    }

    // Шкала отношений −100…+100 и действующие договоры.
    relationMeter(data, countryId) {
        const player = data.playerCountry;
        const rel = Diplomacy.relation(data, player, countryId);
        const [, label, cls] = Diplomacy.level(rel);
        const pact = Diplomacy.pactLeft(data, player, countryId);
        const treaties = [
            Diplomacy.isAllied(data, player, countryId) ? this.tag('🛡️ Союз', 'peace') : '',
            Diplomacy.hasDeal(data, player, countryId) ? this.tag('🤝 Торговля', 'peace') : '',
            pact ? this.tag(`📜 Пакт ${pact} ход.`, 'truce') : '',
        ].join('');
        return `<div class="relation">
            <div class="relation-head"><span class="label">Отношения</span><b class="${cls}">${rel > 0 ? '+' : ''}${rel} · ${label}</b></div>
            <div class="relation-bar"><span style="left:${(rel + 100) / 2}%"></span></div>
            ${treaties ? `<div class="treaties">${treaties}</div>` : ''}
        </div>`;
    }

    // Все дипломатические действия со страной. Недоступное — с причиной;
    // для предложений заранее видно, согласятся ли.
    diplomacyButtons(data, countryId) {
        const player = data.playerCountry;
        if (countryId === player) return '';
        const target = data.countries[countryId];
        if (!target.playable) return '<div class="hint">Территория без собственного правительства.</div>';
        const me = data.countries[player];
        const meter = this.relationMeter(data, countryId);

        const human = data.isHuman(countryId);
        if (data.isAtWar(player, countryId)) {
            const info = data.warInfo(player, countryId);
            if (human) {
                const sent = data.proposalPending(countryId, 'peace');
                return `${meter}
                <div class="war-summary">Война идёт ${info.turns} ход. · заняли ${info.taken} · потеряли ${info.lost}</div>
                <button class="action-btn peace" data-action="peace" data-country="${countryId}" ${sent ? 'disabled' : ''}>
                    🕊️ ${sent ? 'Мир предложен — ждём ответа' : 'Предложить мир'} <small>решит игрок · бесплатно</small>
                </button>
                <button class="action-btn trade-btn" data-action="trade-open" data-country="${countryId}" ${data.proposalPending(countryId, 'trade') ? 'disabled' : ''}>
                    📦 ${data.proposalPending(countryId, 'trade') ? 'Сделка отправлена' : 'Мир на условиях'} <small>области, деньги, запасы в обмен на мир</small></button>`;
            }
            const can = me.influence >= RULES.PEACE_COST;
            return `${meter}
                <div class="war-summary">Война идёт ${info.turns} ход. · заняли ${info.taken} · потеряли ${info.lost}</div>
                <button class="action-btn peace" data-action="peace" data-country="${countryId}" ${can ? '' : 'disabled'}>
                    🕊️ Предложить мир <small>−${RULES.PEACE_COST} влияния</small>
                </button>
                ${can ? '' : `<div class="hint">Нужно ${RULES.PEACE_COST} влияния.</div>`}`;
        }

        const row = (action, icon, name, cost, note, ok, cls = '') => `
            <button class="diplo-act ${cls}" data-action="${action}" data-country="${countryId}" ${ok ? '' : 'disabled'}>
                <span class="da-icon">${icon}</span>
                <span class="da-text"><b>${name}</b><small class="${ok ? '' : 'neg'}">${note}</small></span>
                <span class="da-cost">${cost}</span>
            </button>`;
        const infl = n => `${n} 🔷`;
        const offer = (kind, icon, name, cost, benefit) => {
            // живому игроку — всегда можно предложить, решит он сам
            if (human) {
                const sent = data.proposalPending(countryId, kind);
                return row(kind, icon, name, sent ? '' : 'бесплатно', sent ? 'Отправлено — ждём ответа после хода' : `${benefit} · решит игрок`, !sent);
            }
            const answer = Diplomacy.willAccept(data, countryId, player, kind);
            if (me.influence < cost) return row(kind, icon, name, infl(cost), `Нужно ${cost} влияния`, false);
            return row(kind, icon, name, infl(cost), answer.likely ? `${benefit} · согласятся` : answer.reason, answer.likely);
        };
        const cancel = (kind, icon, name) => row(`cancel-${kind}`, icon, name, '', `Отношения ${DIPLOMACY.BREAK_RELATION}`, true, 'ghost');

        const giftCost = Diplomacy.giftCost(data, countryId);
        let html = data.isHuman(countryId) ? '' : row('gift', '🎁', 'Подарок', this.money(giftCost), 'Улучшает отношения', me.money >= giftCost);

        if (Diplomacy.hasDeal(data, player, countryId)) html += cancel('deal', '🤝', 'Расторгнуть торговый договор');
        else if (Diplomacy.dealCount(data, player) >= DIPLOMACY.DEAL_MAX) html += row('deal', '🤝', 'Торговый договор', infl(DIPLOMACY.DEAL_COST), `Уже ${DIPLOMACY.DEAL_MAX} договора — это максимум`, false);
        else html += offer('deal', '🤝', 'Торговый договор', DIPLOMACY.DEAL_COST, `+${Math.round(DIPLOMACY.DEAL_BONUS * 100)}% к торговле`);

        if (Diplomacy.pactLeft(data, player, countryId)) html += cancel('pact', '📜', 'Разорвать пакт');
        else html += offer('pact', '📜', 'Пакт о ненападении', DIPLOMACY.PACT_COST, `${DIPLOMACY.PACT_TURNS} ходов без войны`);

        if (Diplomacy.isAllied(data, player, countryId)) html += cancel('alliance', '🛡️', 'Выйти из союза');
        else html += offer('alliance', '🛡️', 'Оборонительный союз', DIPLOMACY.ALLIANCE_COST, 'Защищаете друг друга');

        if (Embargo.has(data, player, countryId)) html += row('lift-embargo', '🚫', 'Снять эмбарго', 'бесплатно', 'Отношения +10', true, 'ghost');
        else {
            const lost = Math.round(Math.min(EMBARGO.MAX, Embargo.weight(player)) * 100);
            const allied = Diplomacy.isAllied(data, player, countryId);
            html += row('embargo', '🚫', 'Торговое эмбарго', infl(EMBARGO.INFLUENCE), allied ? 'Сначала выйдите из союза'
                : me.influence < EMBARGO.INFLUENCE ? `Нужно ${EMBARGO.INFLUENCE} влияния`
                : `Их торговля ${lost ? `−${lost}%` : 'почти не пострадает'} · отношения ${EMBARGO.RELATION}`, !allied && me.influence >= EMBARGO.INFLUENCE);
        }

        const tribute = human ? null : Diplomacy.willAccept(data, countryId, player, 'tribute');
        if (!human) {
            const tributeNote = me.influence < DIPLOMACY.TRIBUTE_COST ? `Нужно ${DIPLOMACY.TRIBUTE_COST} влияния`
                : tribute.likely ? `Заплатят ${this.money(Diplomacy.tributeAmount(data, countryId))} · отношения ${DIPLOMACY.TRIBUTE_RELATION}` : tribute.reason;
            html += row('tribute', '💰', 'Потребовать дань', infl(DIPLOMACY.TRIBUTE_COST), tributeNote,
                tribute.likely && me.influence >= DIPLOMACY.TRIBUTE_COST && !Diplomacy.isAllied(data, player, countryId));
        }

        const check = data.canDeclareWar(player, countryId);
        const trade = human ? `<button class="action-btn trade-btn" data-action="trade-open" data-country="${countryId}" ${data.proposalPending(countryId, 'trade') ? 'disabled' : ''}>
                ${data.proposalPending(countryId, 'trade') ? '⏳ Сделка отправлена — ждём ответа' : '📦 Предложить сделку'} <small>деньги, запасы, области, договоры — пакетом</small></button>` : '';
        return `${meter}${trade}${this.helpBlock(data, countryId)}<div class="diplo-acts">${html}</div>
            <button class="action-btn war" data-action="war" data-country="${countryId}" ${check.ok ? '' : 'disabled'}>
                ⚔️ Объявить войну <small>−${RULES.WAR_COST} влияния</small>
            </button>
            ${check.ok ? '' : `<div class="hint">${this.escape(check.reason)}</div>`}`;
    }

    // В карточке страны дипломатия — главное, она сразу под заголовком;
    // в карточке области — под гарнизоном.
    // «Продолжить за США» — в карточке чужой страны и её области.
    switchButton(data, cc) {
        const c = data.countries[cc];
        if (data.multiplayer || data.net || data.gameOver || cc === data.playerCountry || !c.playable || !c.alive || !data.regionsByCountry[cc].length) return '';
        return `<button type="button" class="switch-btn" data-action="switch-country" data-country="${cc}">🔄 Продолжить за ${this.escape(GameData.accusative(c.name))}</button>`;
    }

    placeDiplomacy(top) {
        const block = document.getElementById('diplo-actions');
        const anchor = document.getElementById(top ? 'panel-tags' : 'region-army-container');
        if (anchor.nextElementSibling !== block) anchor.after(block);
        block.classList.toggle('top', top);
    }

    // Войска союзников в области: кто, сколько, какая сила. Свои — можно вернуть.
    garrisonBlock(data, region) {
        const player = data.playerCountry;
        const list = data.garrisonsIn(region.id);
        if (!list.length) return '';
        const visible = region.owner === player || list.some(g => g.cc === player) || Diplomacy.isAllied(data, player, region.owner);
        if (!visible) return '';
        const rows = list.map(g => {
            const mine = g.cc === player;
            return `<div class="garrison-line ${mine ? 'mine' : ''}">🛡️ <b>${this.escape(data.countries[g.cc].name)}${mine ? ' (ваши)' : ''}</b>: ${this.escape(data.describeForces(g.army))} · сила ${data.armyPower(g.army, g.cc)}
                ${mine ? `<button class="mini-btn" type="button" data-action="recall-garrison" data-region="${region.id}">↩ Вернуть домой</button>` : ''}</div>`;
        }).join('');
        return `<div class="garrison-box"><div class="garrison-title">Войска союзников в обороне</div>${rows}</div>`;
    }

    // Совместная операция: объявить удар по вражеской области или увидеть,
    // что союзник её уже наметил.
    operationBlock(data, region) {
        const player = data.playerCountry;
        const ops = data.visibleOperations().filter(o => o.target === region.id);
        const info = ops.map(o => `<div class="operation-line">🎯 Операция: ${this.escape(data.countries[o.by].name)}${o.by === player ? ' (вы)' : ''} — удар на ${o.turn === data.turn ? 'этом' : 'следующем'} ходу, +${Math.round(RULES.OPERATION_BONUS * 100)}% к удару союзников</div>`).join('');
        const canPlan = data.isAtWar(player, region.owner) && Diplomacy.allies(data, player).length > 0 && !ops.some(o => o.by === player);
        const plan = canPlan ? `<button class="mini-btn operation-btn" data-action="operation" data-region="${region.id}">🎯 Совместная операция на следующий ход</button>` : '';
        return info || plan ? `<div class="operation-box">${info}${plan}</div>` : '';
    }

    // Недовольство и восстание в области — видно всем, действовать может хозяин.
    unrestBlock(data, region) {
        const revolt = data.revolts[region.id];
        const mine = region.owner === data.playerCountry;
        if (revolt) {
            const ours = Unrest.garrisonStrength(data, region.id), theirs = Unrest.rebelStrength(data, region.id);
            const cost = Unrest.appeaseCost(data, region.id);
            const sponsor = revolt.sponsor ? data.countries[revolt.sponsor].name : null;
            const capital = data.countries[region.owner].capital === region.id;
            const tried = revolt.triedTurn === data.turn;
            return `<div class="revolt-box">
                <b>🔥 Восстание${Unrest.civilWar(data, region.owner) ? ' · гражданская война' : ''}</b>
                <p>${capital ? `Через ${revolt.left} ход. в столице будет переворот: влияние и четверть казны пропадут.` : `Через ${revolt.left} ход. область отделится${sponsor ? ` и перейдёт под флаг: ${this.escape(sponsor)}` : ''}.`} Налогов область не платит.</p>
                <div class="revolt-power"><span>Мятежники: <b class="neg">${theirs}</b></span><span>Гарнизон: <b class="${ours >= theirs ? 'pos' : 'neg'}">${ours}</b></span></div>
                ${mine ? `<div class="help-chips">
                    <button class="mini-btn war" data-action="suppress" data-region="${region.id}" ${tried ? 'disabled' : ''}>${tried ? 'Уже пытались' : ours >= theirs ? '⚔️ Подавить силой' : '⚔️ Подавить (гарнизон слабее)'}</button>
                    <button class="mini-btn" data-action="appease" data-region="${region.id}" ${data.countries[region.owner].money >= cost ? '' : 'disabled'}>🤝 Уступки · ${this.money(cost)}</button>
                </div><small class="muted">Подавление стоит части гарнизона, при неудаче — больше. Можно перебросить войска и попытаться на следующем ходу.</small>` : ''}
            </div>`;
        }
        if (!mine || (region.unrest || 0) <= 0) return '';
        const pct = Math.round(region.unrest * 100);
        return `<div class="unrest-box ${pct >= REVOLT.WARN * 100 ? 'hot' : ''}">
            <div class="unrest-head"><span>Недовольство</span><b>${pct}%</b></div>
            <div class="mission-bar"><span style="width:${pct}%"></span></div>
            <small>При 100% вспыхнет восстание. Недовольство растёт, пока лояльность ниже ${Math.round(REVOLT.THRESHOLD * 100)}%: снизьте налоги, накормите людей, стройте инфраструктуру.</small>
        </div>`;
    }

    // Помощь игроку или союзнику: деньги и запасы со склада.
    helpBlock(data, countryId) {
        if (!data.isHuman(countryId) && !Diplomacy.isAllied(data, data.playerCountry, countryId)) return '';
        const me = data.countries[data.playerCountry];
        const chip = (kind, amount, label) => `<button class="chip help-chip" data-action="transfer" data-country="${countryId}" data-kind="${kind}" data-amount="${amount}">${label}</button>`;
        const money = [0.1, 0.25, 0.5].map(k => Math.round(Math.max(0, me.money) * k / 1e5) * 1e5).filter(n => n > 0);
        const stock = Object.keys(RESOURCES).map(key => [key, Math.floor(((me.stock && me.stock[key]) || 0) / 2)]).filter(([, n]) => n > 0);
        if (!money.length && !stock.length) return '';
        return `<div class="help-block"><span class="label">Помочь ${data.isHuman(countryId) ? 'игроку' : 'союзнику'}</span>
            <div class="help-chips">${money.map(n => chip('money', n, `💰 ${this.money(n)}`)).join('')}
            ${stock.map(([key, n]) => chip(key, n, `${RESOURCES[key].icon} ${n}`)).join('')}</div>
            <small class="muted">Деньги — из казны, запасы — половина склада. Дойдёт в этот же ход.</small></div>`;
    }

    // Уступить свою область соседу — для мира, обмена или помощи.
    cedeBlock(data, region) {
        const player = data.playerCountry;
        if (region.owner !== player || data.countries[player].capital === region.id) return '';
        const around = [...new Set(data.getNeighbors(region.id).map(id => data.regions[id] && data.regions[id].owner))]
            .filter(cc => cc && cc !== player && data.countries[cc].playable && data.countries[cc].alive && !data.isAtWar(player, cc));
        if (!around.length) return '';
        return `<details class="cede-panel"><summary>Уступить область соседу</summary>
            <p class="hint">Область перейдёт к соседу, войска отойдут в вашу соседнюю область. Отношения +15. Для мирного договора, обмена или помощи союзнику.</p>
            <div class="help-chips">${around.map(cc => `<button class="chip help-chip" data-action="cede" data-region="${region.id}" data-country="${cc}">${this.escape(data.countries[cc].name)}${data.isHuman(cc) ? ' 🎮' : ''}</button>`).join('')}</div></details>`;
    }

    formatGdp(n) { return n >= 1000 ? `${Math.round(n / 1000)} тыс.` : String(n); }

    // Ядерный удар по области противника — если есть готовые боеголовки.
    nuclearBlock(data, region) {
        const player = data.playerCountry;
        if (region.owner === player || !data.isAtWar(player, region.owner) || !Nuclear.isPower(data, player)) return '';
        const stock = Nuclear.stock(data, player);
        const influence = data.countries[player].influence;
        const buttons = Object.entries(NUCLEAR.KINDS).filter(([kind]) => stock[kind] > 0).map(([kind, k]) =>
            `<button class="mini-btn danger nuke-btn" data-action="nuke" data-kind="${kind}" data-region="${region.id}" ${influence < Nuclear.price(data, data.playerCountry, region.id, kind) ? 'disabled' : ''}>${k.icon} ${k.name} · ${stock[kind]} шт. · ${Nuclear.price(data, data.playerCountry, region.id, kind)} влияния</button>`).join('');
        return `<details class="nuke-panel"><summary>☢️ Ядерный удар</summary>
            <p class="hint">Армия области будет почти уничтожена, погибнет часть жителей, постройки разрушены, несколько ходов — заражение без налогов. Мир ответит: санкции на ${Nuclear.turns(NUCLEAR.SANCTION_TURNS)} без голосования и резкое ухудшение отношений со всеми.${Nuclear.isPower(data, region.owner) ? ' <b>У противника есть свой арсенал — ИИ ответит ударом.</b>' : ''}</p>
            <div class="nuke-actions">${buttons}</div></details>`;
    }

    resetPanelSections() {
        this.panel.classList.remove('sea-card');
        document.getElementById('recruit-panel').style.display = 'none';
        document.getElementById('army-action-panel').style.display = 'none';
    }

    // --- генералы и спецоперации ----------------------------------------------------
    generalFace(g) {
        const t = GENERAL_TRAITS[g.trait], rank = Generals.rank(g), next = GENERALS.RANK_XP[rank];
        return `<span class="general-icon">${t.icon}</span><span class="general-text"><b>«${this.escape(g.name)}» <i>${'★'.repeat(rank)}</i></b>
            <small>${t.name}: ${Generals.describe(g)}${next ? ` · до ранга ${rank + 1}: ${next - g.xp} поб.` : ''}</small></span>`;
    }

    // Выбор: кого нанять. region — куда назначить.
    generalHire(data, regionId) {
        const cc = data.playerCountry, me = data.countries[cc], cost = Generals.cost(data, cc);
        if (Generals.list(data, cc).length >= GENERALS.MAX) return '';
        const can = me.influence >= GENERALS.INFLUENCE && me.money >= cost && !data.gameOver;
        return `<p class="hint">Новый генерал: ${this.money(cost)} и ${GENERALS.INFLUENCE} влияния.${can ? '' : ' Пока не хватает.'}</p>
            <div class="general-hire">${Object.entries(GENERAL_TRAITS).map(([id, t]) => {
                const v = Math.round((t.attack || t.defense || t.losses || t.upkeep) * 100);
                return `<button type="button" class="mini-btn" data-action="general-hire" data-key="${id}" data-region="${regionId}" ${can ? '' : 'disabled'}>${t.icon} ${t.name}<small>${t.text} ${t.losses || t.upkeep ? '−' : '+'}${v}%</small></button>`;
            }).join('')}</div>`;
    }

    generalBlock(data, region) {
        const list = Generals.list(data, data.playerCountry);
        const here = list.filter(g => g.region === region.id), away = list.filter(g => g.region !== region.id);
        const rows = here.map(g => `<div class="general-line">${this.generalFace(g)}</div>`).join('');
        const call = away.map(g => `<button type="button" class="mini-btn" data-action="general-move" data-id="${g.id}" data-region="${region.id}" ${g.moved === data.turn ? 'disabled' : ''}>
            ${GENERAL_TRAITS[g.trait].icon} Вызвать «${this.escape(g.name)}»<small>${g.moved === data.turn ? 'уже переезжал' : `сейчас: ${this.escape(data.regions[g.region].name)}`}</small></button>`).join('');
        const more = `${call ? `<div class="general-hire">${call}</div>` : ''}${this.generalHire(data, region.id)}`;
        return `<div class="general-box">${rows}${more ? `<details ${this.openBlocks.has('general') ? 'open' : ''} data-block="general"><summary>🎖️ ${here.length ? 'Другие генералы' : 'Назначить генерала'} · ${list.length}/${GENERALS.MAX}</summary>${more}</details>` : ''}</div>`;
    }

    showGenerals(data) {
        const list = Generals.list(data, data.playerCountry), capital = data.countries[data.playerCountry].capital;
        document.getElementById('generals-content').innerHTML = `<p class="hint">Генерал усиливает войска той области, где стоит, — и когда они наступают, и когда обороняются. За победы растёт в ранге. Если область возьмут, а отойти некуда, он попадёт в плен.</p>`
            + (list.length ? list.map(g => `<div class="general-line">${this.generalFace(g)}
                <button type="button" class="mini-btn" data-action="goto-region" data-region="${g.region}">📍 ${this.escape(data.regions[g.region].name)}</button>
                <button type="button" class="mini-btn" data-action="general-dismiss" data-id="${g.id}">Уволить</button></div>`).join('') : '<p class="muted center">Генералов пока нет.</p>')
            + this.generalHire(data, capital);
        this.showModal('generals-modal');
    }

    opsBlock(data, region) {
        const cc = data.playerCountry, owner = data.countries[region.owner];
        if (region.owner === cc || !owner.playable || Diplomacy.isAllied(data, cc, region.owner)) return '';
        const queued = data.ops.find(o => o.cc === cc && o.region === region.id);
        const rows = queued ? `<p class="hint">${OPS[queued.kind].icon} «${OPS[queued.kind].name}» — в плане хода, шанс ${queued.prob}%.</p>`
            : Object.entries(OPS).map(([kind, op]) => {
                const check = Ops.check(data, cc, region.id, kind);
                return `<button type="button" class="diplo-act" data-action="op" data-key="${kind}" data-region="${region.id}" ${check.ok ? '' : 'disabled'}>
                    <span class="da-icon">${op.icon}</span><span class="da-text"><b>${op.name}</b><small class="${check.ok ? '' : 'neg'}">${check.ok ? op.text : this.escape(check.reason)}</small></span>
                    <span class="da-cost">${Ops.chance(data, cc, region.id, kind)}%<br>${this.money(Ops.cost(data, cc, kind))}</span></button>`;
            }).join('');
        return `<details class="ops-box" data-block="ops" ${this.openBlocks.has('ops') ? 'open' : ''}><summary>🕶️ Спецоперации</summary>
            <p class="hint">Каждая — ещё ${OPS_RULES.INFLUENCE} влияния. Провал: отношения ${OPS_RULES.CAUGHT_RELATION}, влияние −${OPS_RULES.CAUGHT_INFLUENCE}.</p>${rows}</details>`;
    }

    // --- карточка моря -----------------------------------------------------------
    // Та же шторка, что у области: без экономики и приказов войскам, зато с
    // эскадрой, чужими флотами и разведкой (FleetUI.seaCard).
    showSeaInfo(zone, data) {
        const z = Navy.zones()[zone];
        if (!z) return;
        this.badge.className = 'badge sea';
        this.badge.textContent = Navy.fleet(data, zone, data.playerCountry) ? 'Ваша эскадра' : 'Море';
        this.headLoyalty = null;
        document.getElementById('panel-title').textContent = z.name;
        document.getElementById('panel-owner-wrap').style.display = 'none';
        const card = FleetUI.seaCard(data, zone, this);
        document.getElementById('panel-tags').innerHTML = card.tags;
        document.getElementById('region-army-container').innerHTML = card.html;
        const inputs = document.getElementById('sea-move-inputs');
        if (inputs) this.bindSteppers(inputs);
        document.getElementById('diplo-actions').innerHTML = '';
        document.getElementById('development-panel').innerHTML = '';
        document.getElementById('action-buttons-container').style.display = 'none';
        this.resetPanelSections();
        this.panel.classList.add('sea-card');
        this.openPanel();
    }

    // --- карточка страны ---------------------------------------------------------
    // Кто правит страной: у людей — их правитель, у остальных — вымышленный.
    leaderTag(data, cc) {
        const p = Ruler.leader(data, cc);
        return `<span class="tag leader-tag">${Portrait.svg(p, { role: p.human ? 'ruler' : 'leader', size: 28 })}${this.escape(p.name)}</span>`;
    }

    showCountryInfo(country, stats, data) {
        if (!country) return;
        const isPlayer = country.id === data.playerCountry;
        this.badge.className = 'badge country';
        this.badge.textContent = isPlayer ? 'Ваша страна' : 'Страна';
        this.headLoyalty = null;

        document.getElementById('panel-title').textContent = country.name;
        document.getElementById('panel-owner-wrap').style.display = 'none';
        const capital = data.regions[country.capital];
        document.getElementById('panel-tags').innerHTML = [
            this.relationTag(data, country.id),
            country.playable && data.regionsByCountry[country.id].length ? this.leaderTag(data, country.id) : '',
            capital ? `<button type="button" class="tag tag-link" data-action="goto-region" data-region="${capital.id}">🏛️ ${this.escape(capital.name)} ›</button>` : '',
            this.tag(`${stats.regions} обл.`),
            !data.isHuman(country.id) && country.playable ? this.tag(`${World.trait(data, country.id).icon} ${World.trait(data, country.id).name}`, World.traitId(data, country.id) === 'expansionist' ? 'war' : '') : '',
            CountriesDB[country.id]?.gdp ? this.tag(`💵 ВВП $${this.formatGdp(CountriesDB[country.id].gdp)}/чел.`) : '',
            Nuclear.isPower(data, country.id) ? this.tag(`☢️ Ядерная держава${isPlayer || data.nuclear.founders.includes(country.id) ? ` · ${Nuclear.describe(data, country.id)}` : ''}`, 'war') : '',
            Council.sanctioned(data, country.id) ? this.tag(`🚫 Санкции (ещё ${data.sanctions[country.id] - data.turn} ход.)`, 'truce') : '',
            Council.embargoed(data, country.id) ? this.tag('🔒 Эмбарго ООН', 'truce') : '',
            Embargo.against(data, country.id).length ? this.tag(`🚫 Не торгуют: ${this.escape(Embargo.against(data, country.id).map(x => data.countries[x].name).join(', '))}`, 'truce') : '',
            data.un.peacekeepers[country.id] ? this.tag('🪖 Миротворцы ООН', '') : '',
            Council.taken(data, country.id) ? this.tag(`Захватила: ${Council.regionsWord(Council.taken(data, country.id))}`, 'war') : '',
            Unrest.civilWar(data, country.id) ? this.tag('🔥 Гражданская война', 'war')
                : Unrest.revoltsOf(data, country.id).length ? this.tag(`🔥 Восстаний: ${Unrest.revoltsOf(data, country.id).length}`, 'war') : '',
            this.switchButton(data, country.id),
        ].join('');
        this.fillEconomy(data, { countryId: country.id });

        const container = document.getElementById('region-army-container');
        // союзники делятся разведкой: их армии видны как свои
        const seeArmy = isPlayer || data.isAtWar(data.playerCountry, country.id) || Diplomacy.isAllied(data, data.playerCountry, country.id);
        const trait = !data.isHuman(country.id) && country.playable ? World.trait(data, country.id) : null;
        container.innerHTML = (trait ? `<p class="hint trait-hint">${trait.icon} ${trait.name}: ${trait.text}. Богатство: ${Economy.wealth(country.id).toFixed(1)}× от среднего по миру.</p>` : '')
            + this.powerBlock('Военная мощь', data.calculateMilitaryPower(country.id))
            + (seeArmy ? this.armyList(stats.army, 'Вооружённые силы', false)
                : '<div class="hint">Точный состав армии известен только своих войск и противников.</div>');

        this.placeDiplomacy(true);
        document.getElementById('diplo-actions').innerHTML = this.diplomacyButtons(data, country.id);
        document.getElementById('development-panel').innerHTML = '';
        document.getElementById('action-buttons-container').style.display = 'none';
        this.resetPanelSections();
        this.openPanel();
    }

    // --- карточка области ------------------------------------------------------------
    showRegionInfo(region, country, data) {
        if (!region || !country) return;
        const player = data.playerCountry;
        const isOwner = region.owner === player;

        this.badge.className = 'badge region';
        this.badge.textContent = isOwner ? 'Ваша область' : 'Область';
        this.headLoyalty = region.loyalty;
        document.getElementById('panel-title').textContent = region.name;
        document.getElementById('panel-owner-wrap').style.display = 'block';
        const ownerBtn = document.getElementById('panel-owner');
        ownerBtn.textContent = country.name;
        ownerBtn.dataset.country = country.id;
        document.getElementById('panel-color').style.background = country.color;

        const tags = [this.relationTag(data, region.owner)];
        if (data.isCapital(region.id)) tags.push(this.tag('🏛️ Столица', 'capital'));
        if (region.owner !== region.originalOwner) tags.push(this.tag(`Оккупирована (${data.countries[region.originalOwner].name})`, 'war'));
        tags.push(this.tag(`Лояльность ${Math.round(region.loyalty * 100)}%`, region.loyalty < 0.6 ? 'war' : ''));
        if (Council.peacekeeping(data, region) > 1) tags.push(this.tag('🪖 Миротворцы ООН: оборона +30%', ''));
        if (Nuclear.fallout(data, region.id)) tags.push(this.tag(`☢️ Заражение: ещё ${data.nuclear.fallout[region.id] - data.turn} ход., налогов нет`, 'war'));
        const seas = Navy.seasOf(region.id);
        if (seas.length) tags.push(this.tag(`🌊 ${seas.map(z => Navy.zones()[z].name).join(', ')}`, ''));
        if (Seasons.winter(data, region)) tags.push(this.tag(`❄️ Зима: оборона +${Math.round((SEASONS.WINTER_DEFENSE - 1) * 100)}%`, ''));
        if (Navy.blockaded(data, region)) tags.push(this.tag('⚓ Блокада с моря: порт стоит', 'war'));
        if (region.owner !== player && Navy.watched(data, player).has(region.id)) tags.push(this.tag('⛴ Наш флот у берега: гарнизон виден'));
        if (data.revolts[region.id]) tags.push(this.tag('🔥 Восстание', 'war'));
        else if ((region.unrest || 0) >= REVOLT.WARN) tags.push(this.tag(`⚠️ Недовольство ${Math.round(region.unrest * 100)}%`, 'truce'));
        if (isOwner && (region.development.port || 0) > 0 && seas.length) tags.push(`<button class="mini-btn panel-yard" type="button" data-action="open-fleet" data-region="${region.id}">⚓ Верфь · порт ${region.development.port}</button>`);
        document.getElementById('panel-tags').innerHTML = tags.join('') + this.switchButton(data, region.owner);
        this.fillEconomy(data, { region });
        this.renderDevelopment(region, data);

        const isNeighbor = data.isNeighborToPlayer(region.id);
        const offshore = !isOwner && Navy.watched(data, player).has(region.id);
        const reconActive = (region.reconActiveUntil && region.reconActiveUntil >= data.currentDate) || offshore;
        const atWar = data.isAtWar(player, region.owner);
        const allied = Diplomacy.isAllied(data, player, region.owner);
        const canSeePower = isOwner || isNeighbor || reconActive || atWar || allied;
        const canSeeGarrison = isOwner || reconActive || allied;

        let html = canSeePower ? this.powerBlock('Военная мощь области', data.calculateRegionMilitaryPower(region.id)) : '';
        if (canSeeGarrison) {
            html += this.armyList(region.army, 'Гарнизон', isOwner);
        } else {
            const power = data.calculateRegionMilitaryPower(region.id);
            const chance = Math.max(15, 95 - Math.floor(power * 0.05));
            const queued = data.orders.recon.some(o => o.target === region.id);
            html += `
                <h3 class="section-title">Гарнизон</h3>
                <div class="fog-box">
                    <div class="fog-icon">${canSeePower ? '🕵️' : '🌫️'}</div>
                    <div class="fog-text">${canSeePower ? 'Точный состав гарнизона неизвестен.' : 'Данные скрыты туманом войны.'}</div>
                    <div class="fog-chance">Вероятность успеха: ~${chance}%</div>
                    <button class="spy-btn" data-action="spy" data-region="${region.id}" data-chance="${chance}" ${queued ? 'disabled' : ''}>
                        ${queued ? 'Разведка в плане' : `Отправить шпионов (${this.money(RULES.SPY_COST)})`}
                    </button>
                </div>`;
        }
        if (isOwner) html += this.generalBlock(data, region);
        else if (canSeeGarrison) html += Generals.at(data, region.owner, region.id).map(g => `<div class="general-line">${this.generalFace(g)}</div>`).join('');
        html += this.opsBlock(data, region);
        html = this.unrestBlock(data, region) + this.nuclearBlock(data, region) + this.operationBlock(data, region) + this.garrisonBlock(data, region) + html;
        if (data.multiplayer) html += `<button class="mini-btn ping-btn" data-action="ping" data-region="${region.id}">📍 Показать игрокам</button>`;
        document.getElementById('region-army-container').innerHTML = html;
        this.placeDiplomacy(false);
        document.getElementById('diplo-actions').innerHTML = isOwner ? this.cedeBlock(data, region) : this.diplomacyButtons(data, region.owner);
        document.getElementById('action-buttons-container').style.display = isOwner ? 'block' : 'none';
        this.resetPanelSections();
        this.openPanel();
    }

    openPanel() { this.panel.classList.add('active'); document.body.classList.add('sheet-open'); this.syncPanelHead(); }

    // Закреплённая шапка: название (и у области — лояльность) текущей
    // карточки. Обновляется при каждом открытии, а не только при прокрутке:
    // иначе после перехода к другой области висело старое название.
    syncPanelHead() {
        const head = document.getElementById('panel-head');
        head.classList.toggle('scrolled', this.panel.scrollTop > 40);
        const name = document.getElementById('panel-title').textContent;
        const loyalty = this.headLoyalty;
        const pill = loyalty === null || loyalty === undefined ? ''
            : ` <span class="head-loyal ${loyalty < 0.6 ? 'low' : loyalty < 0.8 ? 'mid' : 'ok'}" title="Лояльность">${Math.round(loyalty * 100)}%</span>`;
        const html = `<span class="head-title">${this.escape(name)}</span>${pill}`;
        const el = document.getElementById('panel-head-name');
        if (el.innerHTML !== html) el.innerHTML = html;
    }

    closePanel() {
        this.panel.classList.remove('active');
        document.body.classList.remove('sheet-open');
        document.dispatchEvent(new Event('panelClosed'));
    }

    // Панель закрывается, но режим выбора цели на карте остаётся.
    closePanelKeepTargeting() {
        this.panel.classList.remove('active');
        document.body.classList.remove('sheet-open');
    }

    // --- выбор количества: кнопки вместо клавиатуры ------------------------------------
    // Строка с «−  N  +» и быстрыми долями. Значение живёт в data-value строки.
    stepperRow({ key, icon, label, sub, max, value = 0 }) {
        return `
            <div class="stepper-row" data-key="${key}" data-max="${max}" data-value="${value}">
                <div class="stepper-head">
                    <span class="stepper-label">${icon} ${label}</span>
                    <span class="stepper-sub">${sub}</span>
                </div>
                <div class="stepper-controls">
                    <button class="step-btn" data-step="-1" aria-label="Меньше">−</button>
                    <span class="step-value">${value}</span>
                    <button class="step-btn" data-step="1" aria-label="Больше">+</button>
                    <span class="step-chips">
                        <button class="chip" data-frac="0">0</button>
                        <button class="chip" data-frac="0.5">½</button>
                        <button class="chip" data-frac="1">Все</button>
                    </span>
                </div>
            </div>`;
    }

    bindSteppers(container, onChange) {
        if (container.dataset.bound) return;
        container.dataset.bound = '1';
        container.addEventListener('click', e => {
            const row = e.target.closest('.stepper-row');
            if (!row) return;
            const max = parseInt(row.dataset.max, 10);
            let value = parseInt(row.dataset.value, 10);
            const step = e.target.closest('[data-step]');
            const chip = e.target.closest('[data-frac]');
            if (step) value += parseInt(step.dataset.step, 10);
            else if (chip) value = Math.floor(max * parseFloat(chip.dataset.frac));
            else return;
            this.setStepper(row, value);
            this.haptic(8);
            if (onChange) onChange(row);
        });
    }

    setStepper(row, value) {
        const max = parseInt(row.dataset.max, 10);
        const clamped = Math.max(0, Math.min(max, value));
        row.dataset.value = clamped;
        row.querySelector('.step-value').textContent = clamped;
    }

    readSteppers(container) {
        const values = {};
        for (const row of container.querySelectorAll('.stepper-row')) values[row.dataset.key] = parseInt(row.dataset.value, 10) || 0;
        return values;
    }

    // --- план хода -------------------------------------------------------------------------
    updateOrdersPanel(data) {
        document.dispatchEvent(new CustomEvent('ordersChanged'));
        const panel = document.getElementById('orders-panel');
        const list = document.getElementById('orders-list');
        const count = document.getElementById('orders-count');
        const mine = data.playerOrders();

        const groups = [
            ['recruitment', '🏭', 'recruit', o => o.text],
            ['recon', '🕵️', 'recon', o => `Разведка: ${o.regionName}`],
            ['movements', '🚚', 'move', o => o.text],
            ['attacks', '⚔️', 'attack', o => o.text],
        ];
        const items = [];
        for (const [key, icon, cls, label] of groups) {
            for (const { order, index } of mine[key]) {
                items.push(`<li class="order order-${cls}">
                    <button type="button" class="order-go" data-action="goto-region" data-region="${order.to || order.target || order.regionId}">${icon} ${this.escape(label(order))}</button>
                    <button class="cancel-order-btn" data-type="${key}" data-order-index="${index}" title="Отменить приказ">×</button></li>`);
            }
        }
        // флот: походы эскадр и морская разведка
        const zones = Navy.zones(), cc = data.playerCountry;
        for (const o of data.navalOrders.filter(x => x.cc === cc)) {
            const what = Object.entries(o.ships).map(([k, n]) => `${n} ${SHIPS[k].icon}`).join(' ');
            items.push(`<li class="order order-sea">
                <span>⛴ ${this.escape(`${zones[o.from]?.name} ➔ ${zones[o.to]?.name}`)} (${what})</span>
                <button class="cancel-order-btn" data-type="naval" data-from="${o.from}" data-to="${o.to}" title="Отменить поход">×</button></li>`);
        }
        for (const o of data.ops.filter(x => x.cc === cc)) {
            items.push(`<li class="order order-recon">
                <button type="button" class="order-go" data-action="goto-region" data-region="${o.region}">${OPS[o.kind].icon} ${this.escape(`${OPS[o.kind].name}: ${data.regions[o.region].name}`)} (${o.prob}%)</button>
                <button class="cancel-order-btn" data-type="op" data-region="${o.region}" title="Отменить операцию">×</button></li>`);
        }
        for (const o of data.navalRecon.filter(x => x.cc === cc)) {
            items.push(`<li class="order order-recon">
                <span>🔭 ${this.escape(`Разведка: ${zones[o.zone]?.name}`)}</span>
                <button class="cancel-order-btn" data-type="searecon" data-zone="${o.zone}" title="Отменить разведку">×</button></li>`);
        }
        if (!items.length) { panel.style.display = 'none'; list.innerHTML = ''; return; }
        list.innerHTML = items.join('');
        count.textContent = items.length;
        panel.style.display = 'block';
    }

    // --- итоги хода ----------------------------------------------------------------------------
    showTurnSummary(turnData, onClose) {
        this.closePanel();
        this.hideModal('gov-modal');
        this.hideModal('finance-modal');
        this.hideModal('straits-modal');
        this.hideModal('grand-modal');
        this.hideModal('fleet-modal');
        this.hideModal('diplo-modal');
        this.hideModal('campaign-modal');
        this.hideModal('generals-modal');
        this.hideModal('search-modal');
        this.onSummaryClose = onClose;

        document.getElementById('summary-title').textContent = `Итоги на ${turnData.date}`;
        const net = turnData.financial.net;
        document.getElementById('summary-financial').innerHTML = `
            <div>Доходы: <span class="pos">+${this.money(turnData.financial.income)}</span></div>
            <div>Расходы: <span class="neg">−${this.money(turnData.financial.expense)}</span></div>
            <div class="summary-total">Сальдо: <span class="${net >= 0 ? 'pos' : 'neg'}">${net >= 0 ? '+' : ''}${this.money(net)}</span></div>`;

        let html = '';
        if (turnData.events && turnData.events.length) {
            html += `<div class="event-list">${turnData.events.map(e => `<div class="event">${this.escape(e)}</div>`).join('')}</div>`;
        }
        html += turnData.logs.length
            ? turnData.logs.map(log => this.logBlock(log)).join('')
            : '<div class="muted center">Войска остались на позициях. Боёв с вашим участием не было.</div>';
        if (turnData.worldBattles) html += `<div class="muted center">В мире прошло сражений: ${turnData.worldBattles}.</div>`;
        document.getElementById('summary-content').innerHTML = html;
        this.showModal('summary-modal');
    }

    closeSummary() {
        this.hideModal('summary-modal');
        const next = this.onSummaryClose;
        this.onSummaryClose = null;
        if (next) next();
    }

    logBlock(log) {
        let html = `<div class="log-entry ${log.success ? 'ok' : 'fail'}"><div class="log-message">${this.escape(log.message)}</div>`;
        if (log.detail) html += `<div class="log-detail">${this.escape(log.detail)}</div>`;
        if (log.region) html += `<button type="button" class="log-go" data-action="goto-region" data-region="${log.region}">📍 На карте</button>`;
        if (log.losses) {
            const describe = (obj, prefix) => Object.keys(obj)
                .filter(id => obj[id] > 0)
                .map(id => `${prefix}${obj[id]} ${UnitsDB[id].name}`)
                .join(', ');
            const ours = log.playerIsAttacker ? 'attacker' : 'defender';
            const theirs = log.playerIsAttacker ? 'defender' : 'attacker';
            html += `<div class="log-power">Атака ${log.power.attack} против обороны ${log.power.defense}${log.power.capital ? ' (столица)' : ''}</div>
                <div class="log-losses">
                    <div><b>${log.joint && log.playerIsAttacker ? 'Потери наступавших' : 'Наши потери'}:</b><br><span class="neg">${describe(log.losses[ours], '−') || 'без потерь'}</span></div>
                    <div><b>Потери врага:</b><br><span class="pos">${describe(log.losses[theirs], '−') || 'без потерь'}</span></div>
                </div>`;
        }
        return html + '</div>';
    }

    showHistory(history) {
        this.closePanel();
        this.hideModal('campaign-modal');
        const container = document.getElementById('history-content');
        container.innerHTML = history.length
            ? history.map(turn => {
                const net = turn.financial.net;
                const lines = [...(turn.events || []).map(e => `<div class="history-line">• ${this.escape(e)}</div>`),
                    ...turn.logs.map(l => `<div class="${l.success ? 'pos' : 'neg'} history-line">• ${this.escape(l.message)}</div>`)];
                return `<div class="history-block">
                    <div class="history-head"><strong>${turn.date}</strong>
                        <span class="${net >= 0 ? 'pos' : 'neg'}">Сальдо: ${net >= 0 ? '+' : ''}${this.money(net)}</span></div>
                    ${lines.join('') || '<div class="muted">Событий не зафиксировано.</div>'}</div>`;
            }).join('')
            : '<div class="muted center">Журнал пуст.</div>';
        this.showModal('history-modal');
    }

    // --- решения и конец игры ------------------------------------------------------------------
    showDecision({ title, text, accept, decline, onAccept, onDecline, alt, onAlt, danger }) {
        document.getElementById('decision-title').textContent = title;
        const body = document.getElementById('decision-text');
        body.textContent = text;
        body.classList.toggle('multiline', text.includes('\n'));
        const yes = document.getElementById('decision-accept');
        const no = document.getElementById('decision-decline');
        const other = document.getElementById('decision-alt');
        yes.textContent = accept;
        yes.classList.toggle('danger', !!danger);
        no.textContent = decline;
        other.hidden = !alt;
        other.textContent = alt || '';
        const close = then => { this.hideModal('decision-modal'); yes.onclick = no.onclick = other.onclick = null; then(); };
        yes.onclick = () => close(onAccept);
        no.onclick = () => close(onDecline);
        other.onclick = alt ? () => close(onAlt) : null;
        this.showModal('decision-modal');
        this.haptic(30);
    }

    // Редактор сделки: слева — что отдаём, справа — что просим, внизу — договоры.
    // preset — готовая сделка (для встречного предложения). onSend(offer) → true, если ушла.
    showTradeEditor(data, target, preset, onSend, onCancel) {
        const me = data.playerCountry, them = target;
        const offer = Trade.normalize(preset || {});
        const cMe = data.countries[me], cThem = data.countries[them];
        Economy.initCountry(cMe); Economy.initCountry(cThem);
        const atWar = data.isAtWar(me, them);
        const side = (key, owner, partner, values) => {
            const c = data.countries[owner];
            const regions = Trade.tradableRegions(data, owner, partner);
            return `<div class="trade-side" data-side="${key}">
                <span class="label">${key === 'give' ? 'Вы отдаёте' : 'Вы получаете взамен'}</span>
                <label class="trade-field"><span>💰 Деньги, $M <small>есть ${this.money(Math.max(0, c.money))}</small></span>
                    <input type="number" inputmode="decimal" min="0" step="0.5" data-k="money" value="${values.money ? values.money / 1e6 : ''}" placeholder="0"></label>
                ${Object.entries(RESOURCES).map(([k, r]) => `<label class="trade-field"><span>${r.icon} ${r.name} <small>на складе ${Math.floor(c.stock[k] || 0)}</small></span>
                    <input type="number" inputmode="decimal" min="0" step="1" data-k="${k}" value="${values[k] || ''}" placeholder="0"></label>`).join('')}
                <div class="trade-regions"><span>🗺️ Области ${regions.length ? '' : '<small>— нет приграничных</small>'}</span>
                    ${regions.map(r => `<label class="chip trade-region"><input type="checkbox" data-region="${r.id}" ${values.regions.includes(r.id) ? 'checked' : ''}> ${this.escape(r.name)}</label>`).join('')}</div>
            </div>`;
        };
        const treaty = (t, label, ok, note) => `<label class="chip trade-treaty ${ok ? '' : 'off'}"><input type="checkbox" data-treaty="${t}" ${offer.treaties.includes(t) ? 'checked' : ''} ${ok ? '' : 'disabled'}> ${label}${note ? ` <small>${note}</small>` : ''}</label>`;
        document.getElementById('trade-title').textContent = `Сделка: ${cThem.name}`;
        document.getElementById('trade-body').innerHTML = `
            <p class="hint">Соберите пакет. ${this.escape(cThem.name)} увидит его после хода и примет, откажет или предложит свой вариант. Ничего не списывается, пока сделку не приняли.</p>
            <div class="trade-cols">${side('give', me, them, offer.give)}${side('get', them, me, offer.get)}</div>
            <span class="label">Договоры в придачу</span>
            <div class="trade-treaties">
                ${treaty('peace', '🕊️ Мир', atWar, atWar ? '' : 'войны нет')}
                ${treaty('deal', '🤝 Торговый договор', !Diplomacy.hasDeal(data, me, them), Diplomacy.hasDeal(data, me, them) ? 'уже есть' : '')}
                ${treaty('pact', '📜 Пакт', !Diplomacy.pactLeft(data, me, them), Diplomacy.pactLeft(data, me, them) ? 'уже есть' : '')}
                ${treaty('alliance', '🛡️ Союз', !Diplomacy.isAllied(data, me, them), Diplomacy.isAllied(data, me, them) ? 'уже есть' : '')}
            </div>
            <p class="trade-error neg" id="trade-error"></p>
            <div class="decision-buttons"><button id="trade-cancel" type="button">Отмена</button><button id="trade-send" type="button">Отправить сделку</button></div>`;
        const read = () => {
            const out = { give: { regions: [] }, get: { regions: [] }, treaties: [] };
            for (const el of document.querySelectorAll('#trade-body .trade-side')) {
                const s = out[el.dataset.side];
                for (const input of el.querySelectorAll('input[data-k]')) {
                    const n = parseFloat(String(input.value).replace(',', '.'));
                    if (Number.isFinite(n) && n > 0) s[input.dataset.k] = input.dataset.k === 'money' ? Math.round(n * 1e6) : n;
                }
                for (const box of el.querySelectorAll('input[data-region]:checked')) s.regions.push(box.dataset.region);
            }
            for (const box of document.querySelectorAll('#trade-body input[data-treaty]:checked')) out.treaties.push(box.dataset.treaty);
            return out;
        };
        const close = () => this.hideModal('trade-modal');
        document.getElementById('close-trade-btn').onclick = () => { close(); if (onCancel) onCancel(); };
        document.getElementById('trade-cancel').onclick = () => { close(); if (onCancel) onCancel(); };
        document.getElementById('trade-send').onclick = () => {
            const result = onSend(read());
            if (result && result.ok) close();
            else document.getElementById('trade-error').textContent = (result && result.reason) || 'Не получилось';
        };
        this.showModal('trade-modal');
    }

    // Графики строим по ширине открытого окна — поэтому сначала показать.
    showStats(data) {
        this.showModal('stats-modal');
        Charts.render(document.getElementById('stats-body'), data);
    }

    showGameOver(data) {
        const verdict = Score.verdict(data, data.playerCountry);
        document.getElementById('gameover-title').textContent = verdict.title;
        document.getElementById('gameover-text').textContent = verdict.text;
        this.showModal('gameover-modal');
    }

    renderDevelopment(region, data) {
        const container = document.getElementById('development-panel');
        if (region.owner !== data.playerCountry) {
            container.innerHTML = !data.countries[region.owner].playable && data.isNeighborToPlayer(region.id)
                ? `<summary>Интеграция территории</summary><div class="development-card"><strong>Интеграция территории</strong><p>Территория без суверенного правительства. Установите управление за $500K и 10 влияния. Лояльность начнётся с 50%.</p><button class="mini-btn" data-action="integrate" data-region="${region.id}">Установить управление</button></div>` : '';
            return;
        }
        const project = data.projects.find(p => p.regionId === region.id);
        container.open = false;
        const kinds = data.developKinds(region);
        let html = `<summary>Развитие области${project ? ` · ${project.remaining} ход.` : ` · ${kinds.length} проект${kinds.length === 5 ? 'ов' : 'а'}`}</summary>`;
        if (project) {
            html += `<div class="development-card"><strong>${DEVELOPMENT[project.kind].name}</strong><p>До завершения: ${project.remaining} ход. Средства зарезервированы.</p><button class="mini-btn" data-action="cancel-project" data-region="${region.id}">Отменить · вернуть ${this.money(project.cost)}</button></div>`;
        } else {
            for (const kind of kinds) {
                const plan = DEVELOPMENT[kind];
                const level = region.development[kind] || 0, cost = data.developmentCost(region.id, kind);
                const value = Economy.projectValue(data, region.id, kind);
                const payback = value > 0 ? Math.ceil(cost / value) : null;
                const disabled = level >= 5 || data.countries[data.playerCountry].money < cost || data.gameOver;
                const what = plan.yields
                    ? `больше ресурса «${RESOURCES[plan.yields].icon} ${RESOURCES[plan.yields].name}»`
                    : kind === 'port' ? `⚓ фрахт и морская торговля: продажи дороже, закупки дешевле для всей страны (сейчас +${Math.round(Shipping.portBonus(data, region.owner) * 100)}%)`
                    : `налоги области +${Math.round(INFRA.TAX * 100)}% и лояльность +${Math.round(INFRA.LOYALTY * 100)}% за уровень`;
                html += `<div class="development-card"><strong>${plan.name} · ${level}/5</strong><p>${plan.turns} ход. стройки · ${what} · по нынешним ценам около +${this.money(value)}/ход${payback ? `, окупится за ~${payback} ход.` : ''}${kind === 'industry' ? ' Заводам нужна энергия. Также растёт мощность набора войск.' : ''}</p><button class="mini-btn" data-action="invest" data-region="${region.id}" data-kind="${kind}" ${disabled ? 'disabled' : ''}>${level >= 5 ? 'Максимальный уровень' : `Построить · ${this.money(cost)}`}</button></div>`;
            }
        }
        container.innerHTML = html;
    }

    // --- все области списком -------------------------------------------------
    // Одно окно вместо поиска по карте: где строится, где свободно, что
    // выгоднее построить, где набрать войска. Массовые действия — по
    // показанным фильтром областям и не трогая запас на ход расходов.
    regionsState() {
        if (!this.rg) this.rg = { filter: 'all', sort: 'income', kind: 'best', unit: 'infantry', reserve: true };
        return this.rg;
    }

    // Что показать и в каком порядке.
    regionRows(data) {
        const p = data.playerCountry, st = this.regionsState();
        const enemies = new Set(data.enemiesOf(p));
        const rows = data.getCountryRegions(p).map(region => {
            const project = data.projects.find(x => x.regionId === region.id);
            const front = data.getNeighbors(region.id).some(id => data.regions[id] && enemies.has(data.regions[id].owner));
            const recruiting = data.orders.recruitment.filter(o => o.regionId === region.id && o.country === p);
            const army = Object.values(region.army).reduce((a, n) => a + n, 0);
            return { region, project, front, recruiting, army, income: Unrest.regionTax(data, region),
                restless: !!data.revolts[region.id] || region.loyalty < 0.45, best: this.bestProject(data, region) };
        });
        const pass = {
            all: () => true, free: r => !r.project, building: r => !!r.project, front: r => r.front, restless: r => r.restless,
        };
        const counts = Object.fromEntries(Object.keys(pass).map(k => [k, rows.filter(pass[k]).length]));
        const order = {
            income: (a, b) => b.income - a.income,
            people: (a, b) => b.region.population - a.region.population,
            loyalty: (a, b) => a.region.loyalty - b.region.loyalty,
            army: (a, b) => b.army - a.army,
            payback: (a, b) => (a.best ? a.best.payback : 1e9) - (b.best ? b.best.payback : 1e9),
            name: (a, b) => a.region.name.localeCompare(b.region.name, 'ru'),
        }[st.sort] || (() => 0);
        return { rows: rows.filter(pass[st.filter] || pass.all).sort(order), counts, total: rows.length };
    }

    // Самый быстро окупаемый проект области (или null, если всё на максимуме).
    bestProject(data, region) {
        let best = null;
        for (const kind of data.developKinds(region)) {
            if ((region.development[kind] || 0) >= 5) continue;
            const cost = data.developmentCost(region.id, kind), value = Economy.projectValue(data, region.id, kind);
            const payback = value > 0 ? cost / value : 1e9;
            if (!best || payback < best.payback) best = { kind, cost, payback };
        }
        return best;
    }

    // Запас: деньги на один ход расходов остаются нетронутыми.
    regionsBudget(data) {
        const me = data.countries[data.playerCountry];
        const reserve = this.regionsState().reserve ? Math.max(0, data.countryBalance(data.playerCountry).expense) : 0;
        return { reserve, free: Math.max(0, me.money - reserve) };
    }

    // План массовой стройки: по показанным свободным областям, пока хватает денег.
    bulkBuildPlan(data) {
        const st = this.regionsState();
        let budget = this.regionsBudget(data).free;
        const plan = [];
        for (const r of this.regionRows(data).rows) {
            if (r.project) continue;
            const kind = st.kind === 'best' ? (r.best && r.best.kind) : st.kind;
            if (!kind || (r.region.development[kind] || 0) >= 5 || !data.developKinds(r.region).includes(kind)) continue;
            const cost = data.developmentCost(r.region.id, kind);
            if (cost > budget) continue;
            budget -= cost;
            plan.push({ region: r.region.id, kind, cost });
        }
        return plan;
    }

    // План массового набора: в показанных областях — на всю свободную мощность.
    bulkRecruitPlan(data) {
        const st = this.regionsState(), unit = UnitsDB[st.unit];
        if (!unit || !Tech.unitUnlocked(data.countries[data.playerCountry], st.unit)) return [];
        let budget = this.regionsBudget(data).free;
        const plan = [];
        for (const r of this.regionRows(data).rows) {
            const n = Math.min(Math.floor(data.recruitCapacityLeft(r.region.id) / unit.industryCost), Math.floor(budget / unit.buildCost));
            if (n <= 0) continue;
            budget -= n * unit.buildCost;
            plan.push({ region: r.region.id, unit: st.unit, amount: n, cost: n * unit.buildCost });
        }
        return plan;
    }

    showRegions(data) {
        const st = this.regionsState();
        const me = data.countries[data.playerCountry];
        const { rows, counts, total } = this.regionRows(data);
        const esc = t => this.escape(t);
        const icons = { industry: '🏭', agro: '🌾', oil: '⚡', infra: '🛣️', port: '⚓' };
        const short = { industry: 'Пром', agro: 'Агро', oil: 'Энерго', infra: 'Дороги', port: 'Порт' };
        const units = Object.keys(UnitsDB).filter(u => Tech.unitUnlocked(me, u));
        if (!units.includes(st.unit)) st.unit = units[0];
        const budget = this.regionsBudget(data);
        const build = this.bulkBuildPlan(data), recruit = this.bulkRecruitPlan(data);
        const sum = list => list.reduce((a, x) => a + x.cost, 0);
        const chip = (key, label) => `<button class="chip ${st.filter === key ? 'on' : ''}" type="button" data-rg-filter="${key}" aria-pressed="${st.filter === key}">${label} · ${counts[key]}</button>`;
        const opt = (value, label, current) => `<option value="${value}" ${value === current ? 'selected' : ''}>${label}</option>`;
        const unitRow = unitId => UnitsDB[unitId];
        const list = rows.map(r => {
            const region = r.region;
            const marks = [me.capital === region.id ? '⭐' : '', data.revolts[region.id] ? '🔥' : '', r.front ? '⚔️' : ''].join('');
            const kinds = data.developKinds(region);
            const dev = kinds.map(k => `<span title="${DEVELOPMENT[k].name}">${icons[k]}${region.development[k] || 0}</span>`).join('');
            let works;
            if (r.project) {
                const plan = DEVELOPMENT[r.project.kind];
                works = `<div class="rg-project">🏗️ ${plan.name} → ур. ${(region.development[r.project.kind] || 0) + 1} · ${r.project.remaining} ход.
                    <button class="mini-btn" type="button" data-action="rg-cancel" data-region="${region.id}">✕ Отменить</button></div>`;
            } else {
                works = `<div class="rg-builds">${kinds.map(k => {
                    const level = region.development[k] || 0;
                    if (level >= 5) return `<button class="rg-build" type="button" disabled>${icons[k]} макс.</button>`;
                    const cost = data.developmentCost(region.id, k);
                    const best = r.best && r.best.kind === k;
                    const pay = r.best && best && r.best.payback < 1e8 ? ` · окупится за ~${Math.ceil(r.best.payback)} ход.` : '';
                    return `<button class="rg-build ${best ? 'best' : ''}" type="button" data-action="rg-invest" data-region="${region.id}" data-kind="${k}" ${me.money < cost ? 'disabled' : ''}
                        title="${DEVELOPMENT[k].name} · ${this.money(cost)}${pay}">${best ? '★ ' : ''}${icons[k]} ${short[k]} ${this.money(cost)}</button>`;
                }).join('')}</div>`;
            }
            const unit = unitRow(st.unit);
            const can = unit ? Math.min(Math.floor(data.recruitCapacityLeft(region.id) / unit.industryCost), Math.floor(me.money / unit.buildCost)) : 0;
            const queued = r.recruiting.map(o => `+${o.amount} ${UnitsDB[o.unitId].icon}`).join(' ');
            return `<div class="rg-row ${r.front ? 'front' : ''} ${r.restless ? 'restless' : ''}">
                <div class="rg-head">
                    <button class="rg-name" type="button" data-action="rg-go" data-region="${region.id}"><b>${esc(region.name)}</b> ${marks}</button>
                    <span class="rg-meta">👥 ${this.formatNumber(region.population)} · 💰 ${this.money(r.income)}/ход · ❤️ ${Math.round(region.loyalty * 100)}% · 🪖 ${r.army}</span>
                </div>
                <div class="rg-dev">${dev}${queued ? `<span class="rg-queued">в наборе: ${queued}</span>` : ''}</div>
                ${works}
                <div class="rg-recruit">${unit && can > 0
                    ? `<button class="mini-btn" type="button" data-action="rg-recruit" data-region="${region.id}" data-amount="${can}">🪖 +${can} ${unit.icon} ${esc(unit.name)} · ${this.money(can * unit.buildCost)}</button>`
                    : `<span class="muted">🪖 ${unit && data.recruitCapacityLeft(region.id) < unit.industryCost ? 'мощность набора исчерпана' : 'не хватает денег'}</span>`}</div>
            </div>`;
        }).join('');
        const building = counts.building, free = counts.free;
        document.getElementById('regions-body').innerHTML = `
            <div class="rg-summary">Областей: <b>${total}</b> · 🏗️ строится: <b>${building}</b> · свободно: <b>${free}</b> · казна <b>${this.money(me.money)}</b></div>
            <div class="rg-filters" role="group" aria-label="Какие области показать">
                ${chip('all', 'Все')}${chip('free', 'Без стройки')}${chip('building', 'Строится')}${chip('front', '⚔️ Граница')}${chip('restless', '🔥 Неспокойные')}
            </div>
            <label class="rg-sort">Порядок
                <select data-rg-sort>${opt('income', 'по налогам', st.sort)}${opt('payback', 'по окупаемости стройки', st.sort)}${opt('people', 'по населению', st.sort)}${opt('loyalty', 'сначала нелояльные', st.sort)}${opt('army', 'по армии', st.sort)}${opt('name', 'по названию', st.sort)}</select>
            </label>
            <div class="rg-bulk">
                <div class="rg-bulk-row"><span>🏗️ Построить в показанных без стройки:</span>
                    <select data-rg-kind>${opt('best', '★ самое выгодное', st.kind)}${Object.keys(DEVELOPMENT).map(k => opt(k, `${icons[k]} ${DEVELOPMENT[k].name}`, st.kind)).join('')}</select>
                    <button class="mini-btn" type="button" data-action="rg-build-all" ${build.length ? '' : 'disabled'}>${build.length ? `Построить в ${build.length} обл. · ${this.money(sum(build))}` : 'Нечего или не хватает денег'}</button></div>
                <div class="rg-bulk-row"><span>🪖 Набрать в показанных на всю мощность:</span>
                    <select data-rg-unit>${units.map(u => opt(u, `${UnitsDB[u].icon} ${UnitsDB[u].name} · ${this.money(UnitsDB[u].buildCost)}`, st.unit)).join('')}</select>
                    <button class="mini-btn" type="button" data-action="rg-recruit-all" ${recruit.length ? '' : 'disabled'}>${recruit.length ? `+${recruit.reduce((a, x) => a + x.amount, 0)} в ${recruit.length} обл. · ${this.money(sum(recruit))}` : 'Нет мощности или денег'}</button></div>
                <label class="rg-reserve"><input type="checkbox" data-rg-reserve ${st.reserve ? 'checked' : ''}> Не трогать запас на ход расходов (${this.money(budget.reserve)})</label>
            </div>
            <div class="rg-list">${list || '<p class="muted">Таких областей нет.</p>'}</div>
            <p class="hint">★ — стройка, которая окупится быстрее всех по нынешним ценам. Нажмите название — область откроется на карте. Стройку и набор можно отменить до конца хода, деньги вернутся.</p>`;
        const body = document.getElementById('regions-body');
        if (!body.dataset.bound) {
            body.dataset.bound = '1';
            body.addEventListener('click', e => {
                const f = e.target.closest('[data-rg-filter]');
                if (f) { this.regionsState().filter = f.dataset.rgFilter; this.showRegions(this.rgData); }
            });
            body.addEventListener('change', e => {
                const st = this.regionsState(), t = e.target;
                if (t.matches('[data-rg-sort]')) st.sort = t.value;
                else if (t.matches('[data-rg-kind]')) st.kind = t.value;
                else if (t.matches('[data-rg-unit]')) st.unit = t.value;
                else if (t.matches('[data-rg-reserve]')) st.reserve = t.checked;
                else return;
                this.showRegions(this.rgData);
            });
        }
        this.rgData = data;
        if (!document.getElementById('regions-modal').classList.contains('active')) this.showModal('regions-modal');
    }

    // Задания: три цели с наградой. Выполнил — забрал деньги и влияние,
    // на место приходит новое. Сверху — путь к победе.
    showCampaign(data) {
        this.closePanel();
        Missions.refill(data);
        const p = data.campaignProgress();
        const me = data.countries[data.playerCountry];
        const cats = { army: 'Армия', economy: 'Экономика', science: 'Наука', people: 'Население', diplomacy: 'Дипломатия' };
        const shown = (m, value, target) => {
            if (m.value === 'money') return `${this.money(value)} / ${this.money(target)}`;
            if (m.value === 'population') return `${this.formatNumber(value)} / ${this.formatNumber(target)}`;
            if (m.value === 'surplus') return value ? 'хватает' : 'докупаете';
            if (m.value === 'relation') return `${value > 0 ? '+' : ''}${value} / +${target}`;
            return `${Math.max(0, value)} / ${target}`;
        };
        const cards = data.missions.map((m, i) => {
            const kind = MISSION_KINDS[m.kind];
            const pr = Missions.progress(data, m);
            const reward = `+${this.money(m.reward.money)} · +${m.reward.influence} 🔷`;
            const buttons = pr.done
                ? `<button class="mini-btn peace claim" data-action="mission-claim" data-index="${i}">Забрать награду</button>`
                : `<button class="mini-btn" data-action="mission-go" data-index="${i}">Перейти</button>
                   <button class="mini-btn ghost" data-action="mission-skip" data-index="${i}" ${me.influence >= MISSION_RULES.SKIP_COST ? '' : 'disabled'}>Сменить · ${MISSION_RULES.SKIP_COST} 🔷</button>`;
            return `<div class="mission ${pr.done ? 'done' : ''}">
                <div class="mission-head"><span class="mission-icon">${kind.icon}</span>
                    <div><span class="label">${cats[kind.cat]}</span><b>${this.escape(m.text)}</b></div></div>
                <div class="mission-bar"><span style="width:${Math.round(pr.share * 100)}%"></span></div>
                <div class="mission-meta"><span>${pr.done ? '✓ Выполнено' : shown(m, pr.value, pr.target)}</span><span class="mission-reward">${reward}</span></div>
                <div class="mission-actions">${buttons}</div>
            </div>`;
        }).join('');
        document.getElementById('campaign-content').innerHTML = `
            ${this.goalBlock(data)}
            <p class="hint">Выполняйте задания — за каждое платят деньгами и влиянием. Влияние нужно для договоров, войны и мира. Забранное задание сразу сменяется новым.</p>
            <div class="missions">${cards || '<div class="muted">Новых заданий пока нет.</div>'}</div>
            <p class="hint">Выполнено заданий: ${data.stats.missions || 0}. Неподходящее задание можно сменить; ставшее невыполнимым (например, война закончилась) сменится само в конце хода.</p>
            ${this.rankingBlock(data)}`;
        this.showModal('campaign-modal');
    }

    // Цель партии и как далеко до неё.
    goalBlock(data) {
        const goal = GOALS[data.goal] || GOALS.domination;
        if (goal.turns) {
            const left = Math.max(0, goal.turns - data.turn);
            return `<div class="campaign-hero"><h3>${goal.name}</h3><strong>Осталось ходов: ${left}</strong><progress value="${Math.min(data.turn, goal.turns)}" max="${goal.turns}" aria-label="Ходы партии"></progress><p>${goal.text}</p></div>`;
        }
        if (goal.peace) return `<div class="campaign-hero"><h3>${goal.name}</h3>${this.peacePaths(data)}<p>${goal.text}</p><button class="mini-btn" type="button" data-action="open-grand">🚀 Национальные проекты</button></div>`;
        if (goal.share) {
            const share = Score.humanShare(data);
            return `<div class="campaign-hero"><h3>${goal.name}</h3><strong>${(share * 100).toFixed(1)}% из ${Math.round(goal.share * 100)}%</strong><progress value="${share}" max="${goal.share}" aria-label="Общая цель"></progress><p>${goal.text}</p></div>`;
        }
        const p = data.campaignProgress();
        return `<div class="campaign-hero"><h3>${p.rank}</h3><strong>${p.controlled} / ${p.total}</strong><p>областей суверенных стран под вашим управлением · ${(p.share * 100).toFixed(1)}%</p><progress value="${p.controlled}" max="${p.total}" aria-label="Мировое господство"></progress><p>${goal.text}</p></div>`;
    }

    // Три мирных пути: каждый — столько же полос, сколько условий.
    peacePaths(data) {
        const paths = Grand.paths(data, data.playerCountry);
        return Object.entries(GRAND_GROUPS).map(([key, group]) => `<div class="peace-path"><b>${group.victory}</b>${paths[key].map(row =>
            `<div class="peace-row ${row.ok ? 'ok' : ''}"><span>${row.ok ? '✓ ' : ''}${this.escape(row.text)}</span><progress value="${row.share}" max="1" aria-label="${this.escape(row.text)}"></progress></div>`).join('')}</div>`).join('');
    }

    // --- национальные проекты ------------------------------------------------------
    showGrand(data) {
        this.closePanel();
        this.showModal('grand-modal');
        this.renderGrand(data);
        document.getElementById('grand-content').scrollTop = 0;
    }

    renderGrand(data) {
        const cc = data.playerCountry, g = Grand.peek(data, cc) || { done: {}, now: [] };
        const due = Grand.due(data, cc), week = Grand.week(data, cc);
        const off = data.gameOver ? 'disabled' : '';
        const card = id => {
            const plan = GRAND[id], now = g.now.find(p => p.id === id);
            const head = `<div class="grand-head"><b>${plan.icon} ${plan.name}</b>${id in g.done ? '<span class="pos">✓ готово</span>' : ''}</div><p>${plan.text}</p>`;
            if (id in g.done) return `<div class="grand-card done">${head}</div>`;
            if (now) return `<div class="grand-card now">${head}<progress value="${plan.turns - now.left}" max="${plan.turns}" aria-label="Готовность"></progress>
                <div class="grand-foot"><span>${this.money(now.pay)} за ход · ещё ${now.left} ход.</span><button class="mini-btn" type="button" data-action="grand-stop" data-id="${id}" ${off}>Остановить</button></div></div>`;
            const check = Grand.check(data, cc, id), cost = Grand.cost(data, cc, id, week);
            const why = check.ok ? '' : `<small class="neg">${this.escape(check.reason)}</small>`;
            return `<div class="grand-card">${head}<div class="grand-foot"><span>${this.money(Math.ceil(cost / plan.turns))} за ход · ${plan.turns} ход.<small> всего ${this.money(cost)}</small>${why}</span>
                <button class="mini-btn" type="button" data-action="grand-start" data-id="${id}" ${check.ok ? '' : 'disabled'}>Начать</button></div></div>`;
        };
        const net = data.countryBalance(cc);
        document.getElementById('grand-content').innerHTML = `
            <p class="hint">Программа идёт несколько ходов, платёж — каждый ход из бюджета, эффект остаётся навсегда. Одновременно — до ${GRAND_RULES.PARALLEL}. Баланс за ход сейчас: <b class="${net.income >= net.expense ? 'pos' : 'neg'}">${this.money(net.income - net.expense)}</b>${due ? `, на проекты уходит ${this.money(due)}` : ''}.</p>
            ${data.goal === 'peace' ? `<div class="campaign-hero">${this.peacePaths(data)}</div>` : ''}
            ${Object.entries(GRAND_GROUPS).map(([key, group]) => `<h3 class="section-title">${group.name}</h3>${Object.keys(GRAND).filter(id => GRAND[id].group === key).map(card).join('')}`).join('')}`;
    }

    // Таблица: кто сильнее вырос с начала партии. Люди — всегда в таблице.
    rankingBlock(data) {
        const names = (data.net && data.net.names) || {};
        const rows = Score.ranking(data, data.multiplayer ? 3 : 5);
        const mine = Score.parts(data, data.playerCountry);
        const parts = Object.entries(SCORE_PARTS).map(([k, part]) => `<span title="${part.name}">${part.icon} ${mine[k]}</span>`).join('');
        return `<h3 class="section-title">Рейтинг держав · рост с начала партии</h3>
            <div class="ranking">${rows.map(r => {
                const c = data.countries[r.cc];
                const who = r.cc === data.playerCountry ? ' <small>(вы)</small>' : names[r.cc] ? ` <small>🎮 ${this.escape(names[r.cc])}</small>` : '';
                return `<div class="rank-row ${r.human ? 'human' : ''} ${r.cc === data.playerCountry ? 'me' : ''}">
                    <span class="rank-place">${r.place}</span><span class="swatch" style="background:${c.color}"></span>
                    <span class="rank-name">${this.escape(c.name)}${who}</span>
                    <span class="rank-score">${r.total}</span><span class="rank-gain ${r.gain >= 0 ? 'pos' : 'neg'}">${r.gain >= 0 ? '+' : ''}${r.gain}</span>
                </div>`;
            }).join('')}</div>
            <div class="score-parts">Ваш счёт: ${parts}</div>
            <button class="btn-back stats-open" type="button" data-action="stats">📊 Графики партии</button>
            <p class="hint">Очки: 10 за область, население, налоги и казна, технологии, сила армии. Большие величины считаются «под корнем» — маленькая страна может обогнать большую.</p>`;
    }

    // ООН: что на голосовании, ваше место, действующие меры, состав
    // Совбеза и последние резолюции.
    councilBlock(data) {
        const me = data.playerCountry;
        const name = cc => this.escape(data.countries[cc].name);
        const lines = [];
        const c = data.council;
        if (c) {
            const kind = COUNCIL_KINDS[c.kind];
            const body = kind.body === 'sc' ? 'Совбез' : 'Генассамблея';
            const mine = c.target === me && kind.targeted ? 'против вас; ваш голос — против'
                : !Council.canVote(data, me, c) ? 'вы не голосуете — вы не в Совбезе'
                : me in c.votes ? (c.votes[me] ? 'вы — за' : 'вы — против') : 'ваш голос ещё не отдан';
            lines.push(`${kind.icon} На голосовании (${body}): <b>${this.escape(kind.title(data, c))}</b> · ${mine}`);
        } else {
            const next = data.turn < COUNCIL.FIRST ? COUNCIL.FIRST : COUNCIL.FIRST + Math.ceil((data.turn - COUNCIL.FIRST + 1) / COUNCIL.EVERY) * COUNCIL.EVERY;
            lines.push(`🗓️ Следующая сессия — ход ${next}.`);
        }
        const perm = COUNCIL.SC_PERMANENT.includes(me), elected = data.un.seats.includes(me);
        lines.push(perm ? '🏛️ Вы — постоянный член Совбеза: ваше «против» — вето.'
            : elected ? `🏛️ Вы в Совбезе до хода ${data.un.term}: ваш голос нужен для санкций и миротворцев.`
            : '🏛️ Вы не в Совбезе: голосуете в Генассамблее. Выборы — раз в 16 ходов.');
        const left = until => `ещё ${until - data.turn} ход.`;
        for (const cc of Object.keys(data.sanctions || {}).filter(x => Council.sanctioned(data, x))) {
            lines.push(`🚫 Санкции${cc === me ? ' против вас' : `: ${name(cc)}`} — торговля −${Math.round((1 - COUNCIL.SANCTION_TRADE) * 100)}%, ${left(data.sanctions[cc])}`);
        }
        for (const cc of Object.keys(data.un.embargo).filter(x => Council.embargoed(data, x))) {
            lines.push(`🔒 Оружейное эмбарго${cc === me ? ' против вас' : `: ${name(cc)}`} — без новых родов войск и модернизации, ${left(data.un.embargo[cc])}`);
        }
        for (const [cc, p] of Object.entries(data.un.peacekeepers)) {
            lines.push(`🪖 Миротворцы в ${cc === me ? 'вашей стране' : name(cc)} на границе с ${name(p.against)} — оборона +${Math.round((COUNCIL.PEACEKEEPING_DEFENSE - 1) * 100)}%, ${left(p.until)}`);
        }
        for (const r of data.un.reparations) {
            lines.push(`⚖️ Репарации: ${name(r.from)} → ${name(r.to)}, ${Council.money(r.amount)} за ход, осталось ${r.left}`);
        }
        const members = Council.members(data);
        const record = data.un.record.slice(-5).reverse();
        return `<div class="council-box un-box"><div class="un-title">🇺🇳 ООН</div>${lines.map(l => `<div>${l}</div>`).join('')}
            <details class="un-more"><summary>Совбез и последние резолюции</summary>
                <div class="un-members">${members.map(cc => `<span class="un-member${COUNCIL.SC_PERMANENT.includes(cc) ? ' perm' : ''}${cc === me ? ' me' : ''}">${COUNCIL.SC_PERMANENT.includes(cc) ? '★ ' : ''}${name(cc)}</span>`).join('')}</div>
                ${record.length ? record.map(r => `<div class="un-rec">${r.passed ? '✅' : '❌'} ход ${r.turn}: ${this.escape(r.title)}${r.veto ? ` · вето: ${r.veto.map(name).join(', ')}` : ''}</div>`).join('') : '<div class="muted">Резолюций ещё не было.</div>'}
                <p class="hint">Совбез: 5 постоянных членов с вето и 10 выборных; решение — при 60% «за» и без «против» постоянных. Санкции, эмбарго, миротворцы, принуждение к миру и прекращение огня решает Совбез; вето переносит дело в Генассамблею — там могут осудить агрессора. Помощь, репарации и всеобщее перемирие — Генассамблея. Агрессор — кто захватил чужое в начатой им войне; кто отбился и отбросил напавшего, агрессором не считается.</p>
            </details></div>`;
    }

    // --- дипломатия ----------------------------------------------------------------------------
    // Сводка: войны, союзники и договоры, соседи и крупные державы. Строка
    // страны открывает её карточку — там все действия.
    showDiplomacy(data) {
        const player = data.playerCountry;
        const me = data.countries[player];
        const name = cc => this.escape(data.countries[cc].name);
        const myPower = Math.max(1, data.calculateMilitaryPower(player));
        const rel = cc => {
            const v = Diplomacy.relation(data, player, cc);
            const [, label, cls] = Diplomacy.level(v);
            return `<span class="rel-chip ${cls}">${v > 0 ? '+' : ''}${v} · ${label}</span>`;
        };
        const marks = cc => [
            Diplomacy.isAllied(data, player, cc) ? '🛡️ союз' : '',
            Diplomacy.hasDeal(data, player, cc) ? '🤝 торговля' : '',
            Diplomacy.pactLeft(data, player, cc) ? `📜 пакт ${Diplomacy.pactLeft(data, player, cc)} ход.` : '',
            data.truceLeft(player, cc) ? `🕊️ перемирие ${data.truceLeft(player, cc)} ход.` : '',
            Council.sanctioned(data, cc) ? '🚫 санкции' : '',
        ].filter(Boolean).join(' · ');
        const strength = cc => {
            const ratio = data.calculateMilitaryPower(cc) / myPower;
            const verdict = ratio > 1.5 ? ['сильнее вас', 'neg'] : ratio < 0.67 ? ['слабее вас', 'pos'] : ['на равных', ''];
            const trait = data.isHuman(cc) ? '🎮 игрок · ' : `${World.trait(data, cc).icon} ${World.trait(data, cc).name.toLowerCase()} · `;
            return `${trait}армия <span class="${verdict[1]}">${verdict[0]}</span> (×${ratio.toFixed(1)})`;
        };
        const countryRow = (cc, sub) => `<button class="diplo-row country-row" data-action="open-country" data-country="${cc}">
                <span class="swatch" style="background:${data.countries[cc].color}"></span>
                <span class="cr-text"><b>${name(cc)}</b><small>${sub}</small></span>${rel(cc)}</button>`;

        let html = `<div class="diplo-influence">Влияние: <b>${me.influence}</b> / ${RULES.INFLUENCE_MAX}
            <span class="muted">· +${RULES.INFLUENCE_PER_TURN} за ход и награды за задания</span></div>
            ${this.councilBlock(data)}
            <p class="hint">Отношения улучшают подарки и договоры. Торговый договор: +${Math.round(DIPLOMACY.DEAL_BONUS * 100)}% к выручке и −${Math.round(DIPLOMACY.DEAL_BONUS * 100)}% к закупкам на рынке (до ${DIPLOMACY.DEAL_MAX}). Союзник вступит в войну, если на вас нападут. Нажмите страну, чтобы договориться.</p>`;

        const enemies = data.enemiesOf(player);
        html += '<h3 class="section-title">Ваши войны</h3>';
        html += enemies.length ? enemies.map(cc => {
            const info = data.warInfo(player, cc);
            return `<div class="diplo-row">
                <div><b>${name(cc)}</b><div class="muted">${info.turns} ход. · заняли ${info.taken} · потеряли ${info.lost}</div></div>
                ${data.isHuman(cc)
                    ? `<button class="mini-btn peace" data-action="peace" data-country="${cc}" ${data.proposalPending(cc, 'peace') ? 'disabled' : ''}>${data.proposalPending(cc, 'peace') ? 'Ждём ответа' : 'Мир?'}</button>`
                    : `<button class="mini-btn peace" data-action="peace" data-country="${cc}" ${me.influence >= RULES.PEACE_COST ? '' : 'disabled'}>Мир · ${RULES.PEACE_COST} 🔷</button>`}
            </div>`;
        }).join('') : '<div class="muted">Вы ни с кем не воюете.</div>';

        const alive = cc => data.countries[cc] && data.countries[cc].alive && data.countries[cc].playable;
        const partners = [...new Set([
            ...Diplomacy.partners(data, player, data.alliances), ...Diplomacy.partners(data, player, data.deals),
            ...Diplomacy.partners(data, player, data.pacts).filter(cc => Diplomacy.pactLeft(data, player, cc)),
            ...[...data.truces.keys()].map(k => k.split('|')).filter(p => p.includes(player)).map(p => (p[0] === player ? p[1] : p[0])).filter(cc => data.truceLeft(player, cc)),
        ])].filter(alive);
        html += `<h3 class="section-title">Союзники и договоры · торговых ${Diplomacy.dealCount(data, player)}/${DIPLOMACY.DEAL_MAX}</h3>`;
        html += partners.length ? partners.map(cc => countryRow(cc, marks(cc))).join('')
            : '<div class="muted">Договоров пока нет. Начните с торгового — он выгоден обеим сторонам.</div>';

        const neighbours = data.neighbourCountries(player).filter(cc => alive(cc) && !data.isAtWar(player, cc) && !partners.includes(cc))
            .sort((a, b) => Diplomacy.relation(data, player, b) - Diplomacy.relation(data, player, a));
        html += '<h3 class="section-title">Соседи</h3>';
        html += neighbours.length ? neighbours.map(cc => countryRow(cc, strength(cc))).join('') : '<div class="muted">Остальных сухопутных соседей нет.</div>';

        const shown = new Set([player, ...enemies, ...partners, ...neighbours]);
        const powers = Object.keys(data.countries).filter(cc => alive(cc) && !shown.has(cc))
            .sort((a, b) => data.calculateMilitaryPower(b) - data.calculateMilitaryPower(a)).slice(0, 6);
        if (powers.length) html += '<h3 class="section-title">Крупные державы</h3>' + powers.map(cc => countryRow(cc, strength(cc))).join('');

        const worldWars = [...data.wars.keys()].map(k => k.split('|')).filter(p => !p.includes(player));
        if (worldWars.length) {
            html += '<h3 class="section-title">Войны в мире</h3>'
                + worldWars.map(([a, b]) => `<div class="diplo-row"><span>${name(a)} ⚔️ ${name(b)}</span></div>`).join('');
        }
        document.getElementById('diplo-content').innerHTML = html;
        this.showModal('diplo-modal');
    }

    // --- флот -------------------------------------------------------------------------------------
    showFleet(data, focus = null) {
        this.closePanel();
        this.showModal('fleet-modal');
        FleetUI.render(document.getElementById('fleet-content'), data, this, focus);
        const box = document.getElementById('fleet-content');
        const target = focus && (document.getElementById(`squad-${focus}`) || document.getElementById(`yard-${focus}`));
        if (target) target.scrollIntoView({ block: 'start' }); else box.scrollTop = 0;
    }

    refreshFleet(data) {
        const modal = document.getElementById('fleet-modal');
        if (!modal || !modal.classList.contains('active')) return;
        const box = document.getElementById('fleet-content'), top = box.scrollTop;
        FleetUI.render(box, data, this);
        box.scrollTop = top;
    }

    // --- судоходство и проливы -----------------------------------------------------------------
    // Сверху — порты страны и деньги от моря; дальше проливы: свои (с
    // выбором режима), потом те, от которых зависит торговля, потом прочие.
    showStraits(data, focus = null) {
        this.closePanel();
        this.showModal('straits-modal');
        this.renderStraits(data);
        if (focus) document.getElementById(`strait-${focus}`)?.scrollIntoView({ block: 'start' });
        else document.getElementById('straits-content').scrollTop = 0;
    }

    refreshStraits(data) {
        const modal = document.getElementById('straits-modal');
        if (modal && modal.classList.contains('active')) {
            const box = document.getElementById('straits-content'), top = box.scrollTop;
            this.renderStraits(data);
            box.scrollTop = top;
        }
    }

    renderStraits(data) {
        const cc = data.playerCountry;
        const b = data.countryBalance(cc);
        const name = x => this.escape(data.countries[x].name);
        const levels = Shipping.portLevels(data, cc);
        const ports = data.getCountryRegions(cc).filter(r => (r.development.port || 0) > 0);
        const coastal = data.getCountryRegions(cc).filter(r => Shipping.coastal(r)).length;
        const row = (label, value) => `<div class="budget-row"><span>${label}</span><b>${value}</b></div>`;
        const head = `<div class="fin-block loan"><div class="loan-head"><b>⚓ Ваше судоходство</b><small>${coastal ? `прибрежных областей: ${coastal}` : 'выхода к морю нет'}</small></div>
            ${row('Порты', ports.length ? `${ports.length} · уровни ${levels}` : 'нет')}
            ${row('Бонус морской торговли', `+${(Shipping.portBonus(data, cc) * 100).toFixed(1)}%`)}
            ${row('Фрахт за ход', `<span class="pos">+${this.money(b.shipping)}</span>`)}
            ${b.tolls ? row('Сборы за проливы', `<span class="pos">+${this.money(b.tolls)}</span>`) : ''}
            ${b.transit ? row('Проход чужих проливов', `<span class="neg">−${this.money(b.transit)}</span>`) : ''}
            <p class="hint">${coastal ? 'Порт строится в карточке прибрежной области («Развитие области»), до 5 уровней. Каждый уровень даёт фрахт, а все порты вместе — бонус к продажам и скидку на закупки.' : 'Без берега порты не построить: торговля идёт по суше и через проливы соседей.'}</p></div>`;

        const ids = Object.keys(STRAITS);
        const mine = id => Shipping.keepers(data, id).includes(cc);
        ids.sort((a, b2) => (mine(b2) - mine(a)) || (Shipping.dep(b2, cc) - Shipping.dep(a, cc)) || STRAITS[a].name.localeCompare(STRAITS[b2].name, 'ru'));
        const cards = ids.map(id => {
            const s = STRAITS[id];
            const keepers = Shipping.keepers(data, id);
            const state = k => {
                const p = Shipping.policy(data, id, k);
                const extra = [p.hostile ? 'врагам закрыт' : '', p.deny.length ? `закрыт: ${p.deny.length} стр.` : '', p.allow.length ? `бесплатно: ${p.allow.length} стр.` : ''].filter(Boolean).join(', ');
                return [`${STRAIT_MODES[p.mode].icon} ${p.mode === 'fee' ? `плата ${Math.round(p.fee * 100)}%` : STRAIT_MODES[p.mode].name.toLowerCase()}`, extra];
            };
            let body = keepers.map(k => {
                const [mode, extra] = state(k);
                return `<div class="budget-row"><span>${k === cc ? '<b>Вы</b>' : name(k)}</span><b>${mode}</b></div>${extra ? `<p class="st-extra">${extra}</p>` : ''}`;
            }).join('');
            const dep = Shipping.dep(id, cc);
            if (dep && !mine(id)) {
                const pass = Shipping.passage(data, id, cc);
                const status = pass.blocked ? `<span class="neg">закрыт для вас — теряете ${Math.round(dep * (1 - s.bypass) * 100)}% морской торговли</span>`
                    : pass.fee ? `<span class="neg">плата ${Math.round(pass.fee * 100)}% с ${Math.round(dep * 100)}% торговли</span>` : '<span class="pos">проход свободен</span>';
                body += `<p class="hint">Через пролив идёт ${Math.round(dep * 100)}% вашей морской торговли${s.bypass ? `, в обход можно провезти ${Math.round(s.bypass * 100)}% от неё` : ', обхода нет'}. Сейчас: ${status}.</p>`;
            }
            if (mine(id)) {
                const p = Shipping.policy(data, id, cc);
                const chip = (mode, fee, label) => {
                    const on = p.mode === mode && (mode !== 'fee' || p.fee === fee);
                    return `<button class="chip help-chip ${on ? 'on' : ''}" type="button" data-action="strait-mode" data-strait="${id}" data-mode="${mode}" data-fee="${fee}" ${data.gameOver ? 'disabled' : ''}>${label}</button>`;
                };
                const users = Object.entries(s.users).filter(([x]) => x !== cc && data.countries[x]?.alive).sort((a, b2) => b2[1] - a[1]);
                const off = data.gameOver ? 'disabled' : '';
                // исключения: кому закрыто и кого пропускать бесплатно — чипы со ✕
                const rule = (x, kind) => `<button class="chip help-chip rule-${kind}" type="button" data-action="strait-unrule" data-strait="${id}" data-target="${x}" ${off} title="Убрать исключение">${kind === 'deny' ? '⛔' : '🟢'} ${name(x)} ✕</button>`;
                const rules = [...p.deny.map(x => rule(x, 'deny')), ...p.allow.map(x => rule(x, 'allow'))].join('');
                // в списке — сначала зависящие от пролива, потом все по алфавиту
                const picked = new Set([...p.deny, ...p.allow, cc]);
                const first = users.map(([x]) => x).filter(x => !picked.has(x));
                const rest = Object.values(data.countries).filter(c => c.alive && c.playable && !picked.has(c.id) && !first.includes(c.id))
                    .sort((a, b2) => a.name.localeCompare(b2.name, 'ru')).map(c => c.id);
                const options = [...first, ...rest].map(x => `<option value="${x}">${name(x)}${s.users[x] ? ` · ${Math.round(s.users[x] * 100)}%` : ''}</option>`).join('');
                body += `<div class="st-row"><span class="st-label">Для всех</span><div class="help-chips">${chip('open', 0, '🟢 Открыт')}${SHIPPING.FEES.map(f => chip('fee', f, `💰 ${Math.round(f * 100)}%`)).join('')}${chip('closed', 0, '⛔ Закрыт')}</div></div>
                    <div class="st-row"><span class="st-label">Врагам</span><div class="help-chips">
                        <button class="chip help-chip ${p.hostile ? 'on' : ''}" type="button" data-action="strait-hostile" data-strait="${id}" data-on="${p.hostile ? 0 : 1}" ${off}>🛑 ${p.hostile ? 'Закрыт для врагов — вкл.' : 'Закрывать врагам — выкл.'}</button></div></div>
                    <div class="st-row"><span class="st-label">Исключения</span>${rules ? `<div class="help-chips">${rules}</div>` : '<span class="muted">нет</span>'}</div>
                    <div class="st-pick"><select data-strait-pick="${id}" aria-label="Страна">${options}</select>
                        <button class="chip help-chip" type="button" data-action="strait-rule" data-strait="${id}" data-rule="deny" ${off}>⛔ Закрыть</button>
                        <button class="chip help-chip" type="button" data-action="strait-rule" data-strait="${id}" data-rule="allow" ${off}>🟢 Бесплатно</button></div>
                    <p class="hint">Зависят: ${users.slice(0, 6).map(([x, v]) => `${name(x)} ${Math.round(v * 100)}%`).join(', ')}${users.length > 6 ? ` и ещё ${users.length - 6}` : ''}. Закрытый пролив не пропускает ни торговлю, ни флот этой страны; плата — доход с её торговли. И то и другое портит отношения. «Враги» — с кем война, отношения от −50 или кто под санкциями ООН. Исключения сильнее общего режима.</p>`;
            }
            return `<div class="fin-block loan strait-card ${mine(id) ? 'mine' : ''}" id="strait-${id}"><div class="loan-head"><b>${s.name}</b><small>${mine(id) ? 'ваш пролив' : dep ? `ваша торговля: ${Math.round(dep * 100)}%` : ''}</small></div>${body}</div>`;
        }).join('');
        document.getElementById('straits-content').innerHTML = `${head}<h3 class="section-title">Проливы</h3>${cards}`;
    }

    // --- финансы ---------------------------------------------------------------------------------
    showFinance(data) {
        this.closePanel();
        // сначала показать: графикам нужна настоящая ширина окна
        this.showModal('finance-modal');
        Finance.render(document.getElementById('finance-content'), data, this);
    }

    // Окно открыто — перерисовать после займа или смены налога.
    refreshFinance(data) {
        const modal = document.getElementById('finance-modal');
        if (modal && modal.classList.contains('active')) Finance.render(document.getElementById('finance-content'), data, this);
    }

    // --- правительство -----------------------------------------------------------------------------
    // Финансы: мировой цикл и госдолг с кнопками «занять» и «вернуть».
    // Займы: облигации, МВФ, банк — и мировой цикл.
    renderFinance(data) {
        const player = data.countries[data.playerCountry];
        const cc = player.id;
        const balance = data.countryBalance(cc);
        const cycle = Economy.cycle(data);
        const left = data.cycle ? Math.max(0, data.cycle.until - data.turn) : 0;
        const off = data.gameOver;
        const chip = (action, amount, label, ok) => `<button class="chip help-chip" type="button" data-action="${action}" data-amount="${amount}" ${ok && !off ? '' : 'disabled'}>${label}</button>`;
        const row = (name, value) => `<div class="budget-row"><span>${name}</span><b>${value}</b></div>`;
        const card = (icon, title, note, body) => `<div class="fin-block loan"><div class="loan-head"><b>${icon} ${title}</b><small>${note}</small></div>${body}</div>`;
        const week = Math.max(1e5, Math.round(balance.tax / 1e5) * 1e5);

        // облигации
        const owed = Credit.bondsOwed(data, cc), bondLimit = Credit.bondLimit(data, cc);
        const bondMax = Math.floor(Credit.bondRoom(data, cc) / (1 + BOND.RATE * BOND.GRACE) / 1e5) * 1e5;
        const bondList = Credit.peek(data, cc)?.bonds || [];
        const next = bondList.length ? bondList.reduce((a, b) => (b.start < a.start ? b : a)) : null;
        const due = Credit.due(data, cc);
        const bondStep = Math.max(BOND.MIN, week * 2);
        const bonds = card('🏛️', 'Облигации внутреннего займа', `выплаты через ${BOND.GRACE} ходов`,
            row('В обращении', `${this.money(owed)} <small class="muted">из ${this.money(bondLimit)}</small>`)
            + (due.bonds ? row('Выплаты сейчас', `<span class="neg">−${this.money(due.bonds)}</span>/ход`)
                : next ? row(`Выплаты с хода ${next.start}`, `−${this.money(next.pay)}/ход`) : '')
            + `<div class="help-chips">${chip('bonds', bondStep, `Выпустить ${this.money(bondStep)}`, bondMax >= bondStep)}
                ${bondMax > bondStep ? chip('bonds', bondMax, `Весь остаток ${this.money(bondMax)}`, true) : ''}</div>
            <p class="hint">Сумма скромная — до ${BOND.WEEKS} недельных налогов, зато ${BOND.GRACE} ходов ничего не платите. Потом долг с процентом за отсрочку (+${Math.round(BOND.RATE * BOND.GRACE * 100)}%) гасится за ${BOND.TERM} ходов.</p>`);

        // МВФ
        const program = Credit.peek(data, cc)?.imf;
        let imfBody;
        if (program) {
            const now = Credit.imfViolations(data, cc);
            const conds = program.conditions.map(k => `<span class="imf-cond ${program.broken || now.includes(k) ? 'bad' : 'ok'}">${program.broken || now.includes(k) ? '⚠️' : '✓'} ${IMF_CONDITIONS[k].name}</span>`).join('');
            imfBody = row('Программа', this.money(program.total))
                + row('Осталось вернуть', this.money(program.left))
                + (due.imf ? row('Выплата', `<span class="neg">−${this.money(due.imf)}</span>/ход`) : '')
                + (program.second > 0 ? row(`Второй транш через ${Math.max(0, program.trancheAt - data.turn)} ход.`, this.money(program.second)) : '')
                + `<div class="imf-conds">${conds}</div>`
                + `<p class="hint ${program.broken || now.length ? 'neg' : ''}">${program.broken ? 'Программа заморожена за нарушение: долг гасится вдвое быстрее.'
                    : now.length ? 'Сейчас условие нарушено — если не исправить до конца хода, МВФ заморозит программу.' : 'Условия соблюдаются.'}</p>`;
        } else {
            const offer = Credit.imfOffer(data, cc);
            if (offer.ok) {
                const who = offer.aggressor ? (offer.branded
                    ? `Вы — жертва агрессии, и ООН уже признала агрессором страну ${data.countries[offer.aggressor].name}: МВФ даёт ${offer.weeks} недельных налогов и мягкие условия.`
                    : `Вы — жертва агрессии (${data.countries[offer.aggressor].name}): МВФ даёт больше — ${offer.weeks} недельных налогов — и мягче.`) : '';
                imfBody = row('Программа', this.money(offer.total))
                    + row('Сразу', this.money(offer.first))
                    + row(`Через ${IMF.TRANCHE_TURNS} ходов`, this.money(offer.total - offer.first))
                    + `<div class="imf-conds">${offer.conditions.map(k => `<span class="imf-cond">${IMF_CONDITIONS[k].name}</span>`).join('')}</div>`
                    + `<div class="help-chips"><button class="chip help-chip" type="button" data-action="imf" ${off ? 'disabled' : ''}>Взять программу МВФ</button></div>`
                    + `<p class="hint">${who ? who + ' ' : ''}Крупная сумма, но выплаты — со следующего хода, ${IMF.TERM} ходов. Второй транш (${Math.round((1 - IMF.FIRST) * 100)}%) — через ${IMF.TRANCHE_TURNS} ходов, если условия соблюдены.</p>`;
            } else imfBody = `<p class="hint">${offer.reason}.</p>`;
        }
        const imf = card('🏦', 'Международный валютный фонд', 'крупно, с условиями', imfBody);

        // банк
        const debt = player.debt || 0;
        const limit = Economy.debtLimit(data, cc);
        const rating = Economy.debtRating(data, cc);
        const rate = Economy.rateFor(debt, balance.tax);
        const room = Math.max(0, limit - debt);
        const bank = card('💳', 'Банковский кредит', 'проценты каждый ход',
            row('Долг банкам', `${this.money(debt)} <small class="muted">из ${this.money(limit)}</small>`)
            + row('Кредитный рейтинг', `<span class="rating-${rating.grade}">${rating.grade} · ${rating.text}</span>`)
            + row('Ставка за ход', `${(rate * 100).toFixed(2)}%${debt ? ` · −${this.money(balance.interest)}` : ''}`)
            + `<div class="help-chips">
                ${chip('borrow', week, `Занять ${this.money(week)}`, room >= week)}
                ${chip('borrow', week * 4, `Занять ${this.money(week * 4)}`, room >= week * 4)}
                ${debt ? chip('repay', Math.min(debt, week), `Вернуть ${this.money(Math.min(debt, week))}`, player.money > 0) : ''}
                ${debt > week ? chip('repay', debt, 'Вернуть всё', player.money >= debt) : ''}
            </div>
            <p class="hint">До ${DEBT.LIMIT_WEEKS} недельных налогов. Чем больше долг, тем выше ставка — выгодно брать на стройки, которые быстро окупятся.</p>`);

        const alert = player.money < 0 ? `<div class="fin-alert">💸 Казна в минусе: со второго такого хода армия начнёт разбегаться. Быстрее всего помогут облигации — платить по ним только через ${BOND.GRACE} ходов.</div>` : '';
        document.getElementById('gov-finance').innerHTML = `${alert}${bonds}${imf}${bank}
            <div class="fin-block"><div class="cycle-line ${data.cycle ? data.cycle.phase : 'normal'}"><b>${cycle.icon} ${cycle.name}</b><small>${cycle.text}${left ? ` Ещё ${left} ход.` : ''}</small></div></div>`;
    }

    renderGovernment(data) {
        const player = data.countries[data.playerCountry];

        const select = document.getElementById('gov-policy');
        select.innerHTML = Object.entries(POLICIES).map(([key, policy]) => `<option value="${key}">${policy.name}</option>`).join('');
        select.value = player.policy;
        const cooldown = Math.max(0, 3 - (data.turn - player.policyChangedAt));
        select.disabled = cooldown > 0 || player.influence < 5 || data.gameOver;
        document.getElementById('gov-policy-note').textContent = `${POLICIES[player.policy].description} Смена: 5 влияния.${cooldown ? ` Доступна через ${cooldown} ход.` : ''}`;
        document.getElementById('gov-tax-val').textContent = Math.round(player.taxRate * 100) + '%';
        document.getElementById('gov-tax-slider').value = player.taxRate;
        const penalty = GameData.taxPenalty(player.taxRate);
        const target = Math.min(1, 1 + POLICIES[player.policy].loyalty - penalty);
        const note = document.getElementById('gov-tax-note');
        note.textContent = penalty > 0
            ? `Высокий налог: лояльность будет снижаться до ${Math.round(target * 100)}% — а с ней и сбор.`
              + (target < REVOLT.THRESHOLD ? ` ⚠️ Ниже ${Math.round(REVOLT.THRESHOLD * 100)}% копится недовольство — начнутся восстания и области могут отделиться.` : '')
            : 'Налог до 10% не снижает лояльность.';
        note.classList.toggle('neg', target < REVOLT.THRESHOLD);

        this.renderEconomy(data);
    }

    // Ресурсы страны: сколько производим и тратим, запас на складе, цена
    // на мировом рынке и что делать с излишком.
    renderEconomy(data) {
        const player = data.countries[data.playerCountry];
        Economy.initCountry(player);
        const f = Economy.flows(data, player.id);
        const n = v => (Math.abs(v) >= 100 ? Math.round(v) : Math.round(v * 10) / 10).toLocaleString('ru-RU');
        const html = Object.entries(RESOURCES).map(([key, res]) => {
            const { prod, need } = f[key];
            const net = prod - need;
            const price = data.market[key];
            const change = Math.round((price / res.price - 1) * 100);
            const stock = player.stock[key];
            const weeks = need > 0 ? stock / need : 0;
            const fill = Math.min(100, Math.round((weeks / ECONOMY.STOCK_CAP) * 100));
            const sat = player.economy ? player.economy.sat[key] : 1;
            const selling = player.trade[key] === 'sell';
            let note;
            if (sat < 0.95) note = `<span class="neg">В прошлый ход не хватило ${Math.round((1 - sat) * 100)}%.</span> `;
            else note = '';
            if (net >= 0) note += selling
                ? `Излишек ${n(net)} продаётся: около <span class="pos">+${this.money(net * price)}</span> в ход.`
                : `Излишек ${n(net)} копится на складе (до ${ECONOMY.STOCK_CAP} недель запаса).`;
            else note += `Нехватка ${n(-net)} докупается: около <span class="neg">−${this.money(-net * price)}</span> в ход.`;
            return `<div class="res-card ${sat < 0.95 ? 'short' : net < 0 ? 'import' : 'ok'}">
                <div class="res-head"><b>${res.icon} ${res.name}</b>
                    <span class="res-price">${this.money(price)} <small class="${change > 0 ? 'neg' : change < 0 ? 'pos' : 'muted'}">${change > 0 ? '+' : ''}${change}%</small></span></div>
                <div class="res-flow"><span>Производство <b>${n(prod)}</b></span><span>Потребление <b>${n(need)}</b></span>
                    <b class="${net >= 0 ? 'pos' : 'neg'}">${net >= 0 ? '+' : '−'}${n(Math.abs(net))}</b></div>
                <div class="res-stock"><div class="res-bar"><i style="width:${fill}%"></i></div><small>Склад ${n(stock)} · ${weeks.toFixed(1)} нед.</small></div>
                <p class="hint">${note}</p>
                <label class="switch switch-sm" ${net < 0 ? 'hidden' : ''}><input type="checkbox" data-action="trade" data-key="${key}" ${selling ? 'checked' : ''}>
                    <span class="switch-track" aria-hidden="true"></span><span>Продавать излишки</span></label>
            </div>`;
        }).join('');
        document.getElementById('gov-economy').innerHTML = html
            + `<p class="hint">Цены мирового рынка растут, когда товара не хватает, и падают при избытке. Воюющая страна под блокадой торгует только на ${Math.round(ECONOMY.WAR_TRADE * 100)}%.</p>`
            + (Embargo.reach(data, player.id) < 0.995 ? `<p class="hint neg">🚫 Эмбарго: торговля −${Math.round((1 - Embargo.reach(data, player.id)) * 100)}%.${Embargo.against(data, player.id).length ? ` Против нас: ${this.escape(Embargo.against(data, player.id).map(x => data.countries[x].name).join(', '))}.` : ''}</p>` : '');
    }

    // Три значка в верхней панели: зелёный — хватает, жёлтый — докупаем,
    // красный — не хватило в прошлый ход.
    updateResourceStatus(data) {
        const player = data.countries[data.playerCountry];
        if (!player || !data.regionsByCountry[player.id]?.length) return;
        const f = Economy.flows(data, player.id);
        const states = [];
        for (const el of document.querySelectorAll('#res-status [data-k]')) {
            const key = el.dataset.k;
            const sat = player.economy ? player.economy.sat[key] : 1;
            const state = sat < 0.95 ? 'short' : f[key].prod < f[key].need ? 'import' : 'ok';
            el.className = state;
            el.title = `${RESOURCES[key].name}: ${state === 'short' ? 'не хватает' : state === 'import' ? 'докупаем на рынке' : 'хватает'}`;
            states.push(state);
        }
        // словами под значками — чтобы не читать состояние только по цвету
        const sub = document.getElementById('res-sub');
        const worst = states.includes('short') ? 'short' : states.includes('import') ? 'import' : 'ok';
        sub.textContent = { short: 'нехватка', import: 'докупаем', ok: 'всё есть' }[worst];
        sub.className = 'stat-sub ' + worst;
    }

    // --- наука ----------------------------------------------------------------------------------
    // Дерево по веткам: изучено / идёт / можно начать / закрыто. Ниже —
    // модернизация открытых родов войск.
    showScience(data) {
        this.closePanel();
        const player = data.countries[data.playerCountry];
        Tech.init(player);
        const money = player.money;
        const active = player.research;
        let html = '';

        if (active) {
            const tech = TECH_TREE[active.id];
            const refund = active.started === data.turn ? tech.cost : Math.round(tech.cost / 2);
            const done = Math.round((1 - active.remaining / tech.turns) * 100);
            html += `<div class="sci-active"><div><span class="label">Идёт исследование</span>
                <b>${tech.icon} ${tech.name}</b><small>Осталось ходов: ${active.remaining}</small>
                <div class="res-bar"><i style="width:${done}%"></i></div></div>
                <button class="mini-btn" data-action="tech-cancel">Отменить · вернуть ${this.money(refund)}</button></div>`;
        } else {
            html += `<p class="hint sci-idle">Лаборатории свободны. Выберите исследование: деньги списываются сразу, результат — через несколько ходов. Одновременно идёт одно.</p>`;
        }

        for (const [branchId, branch] of Object.entries(TECH_BRANCHES)) {
            html += `<h3 class="section-title">${branch.icon} ${branch.name}</h3><div class="sci-branch">`;
            for (const [id, tech] of Object.entries(TECH_TREE)) {
                if (tech.branch !== branchId) continue;
                const done = Tech.has(player, id);
                const running = active && active.id === id;
                const missing = tech.requires.filter(r => !Tech.has(player, r));
                const unit = tech.unlocks ? UnitsDB[tech.unlocks] : null;
                const state = done ? 'done' : running ? 'running' : missing.length ? 'locked' : 'open';
                let action;
                if (done) action = '<span class="sci-state pos">✓ Изучено</span>';
                else if (running) action = `<span class="sci-state">Идёт · ${active.remaining} ход.</span>`;
                else if (missing.length) action = `<span class="sci-state muted">🔒 Нужно: ${missing.map(r => TECH_TREE[r].name).join(', ')}</span>`;
                else action = `<button class="mini-btn" data-action="tech" data-key="${id}" ${active || money < tech.cost ? 'disabled' : ''}>${this.money(tech.cost)} · ${tech.turns} ход.</button>`;
                html += `<div class="sci-card ${state}"><div class="sci-head"><b>${tech.icon} ${tech.name}</b>${action}</div>
                    <p>${tech.text}</p>
                    ${unit ? `<div class="sci-unit">Новый род войск: ${unit.icon} ${unit.name} · атака ${unit.baseAttack} · оборона ${unit.baseDefense} · ${this.money(unit.buildCost)}</div>` : ''}
                </div>`;
            }
            html += '</div>';
        }

        html += this.arsenalBlock(data, player);
        html += `<h3 class="section-title">⚙️ Модернизация войск</h3>
            <p class="hint">Каждая ступень — +${Math.round(MODERNIZATION.STEP * 100)}% к силе рода войск, до ${MODERNIZATION.MAX}-й. Сразу, но каждая следующая дороже.</p>`;
        html += Object.keys(UnitsDB).filter(id => Tech.unitUnlocked(player, id)).map(unitId => {
            const unit = UnitsDB[unitId];
            const level = player.tech[unitId] || 1;
            return this.researchRow(unitId, `${unit.icon} ${unit.name}`,
                `ступень ${level}/${MODERNIZATION.MAX} · сила +${Math.round((level - 1) * MODERNIZATION.STEP * 100)}%`, data.techCost(player.id, unitId), money);
        }).join('');
        document.getElementById('science-content').innerHTML = html;
        this.showModal('science-modal');
    }

    // Ядерный арсенал: запас, сборка, чем грозит. Виден, когда изучена бомба.
    arsenalBlock(data, player) {
        if (!Tech.has(player, 'nuclear')) return '';
        const building = data.nuclear.building[player.id];
        let html = `<h3 class="section-title">☢️ Ядерный арсенал</h3><div class="sci-card arsenal">
            <div class="sci-head"><b>В арсенале: ${Nuclear.describe(data, player.id)}</b></div>
            <p>Содержание: ${this.money(Nuclear.upkeep(data, player.id))} за ход. Удар — в карточке области противника, стоит влияния. На ответный удар влияние не нужно.</p>`;
        if (building) {
            const k = NUCLEAR.KINDS[building.kind];
            const refund = building.started === data.turn ? k.cost : Math.round(k.cost / 2);
            html += `<div class="sci-active"><div><span class="label">Идёт сборка</span><b>${k.icon} ${k.name}</b>
                <small>Осталось ходов: ${building.left}</small><div class="res-bar"><i style="width:${Math.round((1 - building.left / k.turns) * 100)}%"></i></div></div>
                <button class="mini-btn" data-action="nuke-cancel">Отменить · вернуть ${this.money(refund)}</button></div>`;
        } else {
            for (const [kind, k] of Object.entries(NUCLEAR.KINDS)) {
                if (!Tech.has(player, k.tech)) continue;
                html += this.researchRow(kind, `${k.icon} Собрать: ${k.name.toLowerCase()}`,
                    `${k.turns} ход. · содержание ${this.money(k.upkeep)}/ход`, k.cost, player.money).replace('data-action="research"', 'data-action="nuke-build"');
            }
            if (!data.nuclear.powers.includes(player.id)) html += '<p class="hint">Первая боеголовка — это испытание: отношения со всеми ухудшатся, Совбез ООН обсудит санкции.</p>';
        }
        return html + '</div>';
    }

    // Точка на кнопке «Наука»: лаборатории простаивают, а деньги есть.
    updateScienceBadge(data) {
        const player = data.countries[data.playerCountry];
        const badge = document.getElementById('sci-badge');
        if (!player || !badge) return;
        Tech.init(player);
        const idle = !player.research && Object.entries(TECH_TREE).some(([id, t]) =>
            !Tech.has(player, id) && t.requires.every(r => Tech.has(player, r)) && player.money >= t.cost);
        badge.classList.toggle('visible', idle);
    }

    researchRow(key, label, sub, cost, money) {
        const button = cost === null
            ? '<span class="muted">максимум</span>'
            : `<button class="mini-btn" data-action="research" data-key="${key}" ${money >= cost ? '' : 'disabled'}>${this.money(cost)}</button>`;
        return `<div class="research-row"><div><b>${label}</b><div class="muted">${sub}</div></div>${button}</div>`;
    }
}
