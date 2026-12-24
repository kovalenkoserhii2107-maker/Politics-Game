// =====================================================================
// ОКНА ПРАВИТЕЛЯ: знакомство, двор и семья, сцены с выбором
//
// Всё, что меняет партию, идёт через data.act: setupRuler, courtAction,
// answerDecision. Здесь только показ.
// =====================================================================
class RulerUI {
    constructor(game) {
        this.game = game;
        this.ui = game.ui;
        this.open = null;           // чья карточка раскрыта
        this.ui.showScene = (scene, answer, done) => this.showScene(scene, answer, done);
        document.getElementById('ruler-content').addEventListener('click', e => {
            const b = e.target.closest('[data-court]');
            if (b) this.click(b);
        });
        document.getElementById('close-ruler-btn').addEventListener('click', () => this.ui.modalBack('ruler-modal'));
    }

    get data() { return this.game.data; }
    get ruler() { return Ruler.of(this.data, this.data.playerCountry); }
    e(s) { return this.ui.escape(s); }

    static bar(label, value, tone) {
        return `<div class="rl-bar ${tone || (value < 30 ? 'bad' : value < 50 ? 'warn' : 'good')}"><span>${label}</span><i><b style="width:${value}%"></b></i><em>${value}</em></div>`;
    }

    // --- знакомство в начале партии ----------------------------------------------
    setup(done) {
        const d = this.data, cc = d.playerCountry, r = this.ruler;
        if (!r || !r.fresh || d.gameOver) { done(); return; }
        const plan = { name: r.me.name, sex: r.me.sex, look: r.me.look, origin: r.me.origin };
        const box = document.getElementById('setup-body'), input = () => document.getElementById('setup-name');
        const roll = (sex, face) => {
            const p = People.make(cc, Math.random, { sex });
            plan.look = p.look;
            if (!face) { plan.sex = sex; plan.name = p.name; }
        };
        const draw = () => {
            box.innerHTML = `<div class="setup-face">${Portrait.svg({ ...r.me, ...plan }, { role: 'ruler', mood: 0.4, size: 112 })}
                    <button type="button" class="mini-btn" data-setup="face">🎲 Другое лицо</button></div>
                <label class="label" for="setup-name">Как вас зовут</label>
                <div class="setup-row"><input id="setup-name" maxlength="28" autocomplete="off" value="${this.e(plan.name)}"><button type="button" class="mini-btn" data-setup="name" aria-label="Другое имя">🎲</button></div>
                <div class="setup-sex" role="group" aria-label="Пол">${[['m', 'Он'], ['f', 'Она']].map(([k, t]) => `<button type="button" data-setup="sex" data-key="${k}" aria-pressed="${plan.sex === k}">${t}</button>`).join('')}</div>
                <div class="label">Кем вы были до власти</div>
                <div class="setup-origins">${Object.entries(ORIGINS).map(([k, o]) => `<button type="button" data-setup="origin" data-key="${k}" aria-pressed="${plan.origin === k}"><span>${o.icon}</span><b>${o.name}</b><small>${o.text}</small></button>`).join('')}</div>`;
        };
        document.getElementById('setup-country').textContent = d.countries[cc].name;
        draw();
        box.onclick = e => {
            const b = e.target.closest('[data-setup]');
            if (!b) return;
            plan.name = input().value.trim() || plan.name;
            const kind = b.dataset.setup;
            if (kind === 'face') roll(plan.sex, true);
            if (kind === 'name') { const look = plan.look; roll(plan.sex); plan.look = look; }
            if (kind === 'sex' && b.dataset.key !== plan.sex) roll(b.dataset.key);
            if (kind === 'origin') plan.origin = b.dataset.key;
            draw();
            box.querySelector(`[data-setup="${kind}"]${b.dataset.key ? `[data-key="${b.dataset.key}"]` : ''}`)?.focus({ preventScroll: true });
        };
        document.getElementById('setup-go').onclick = () => {
            plan.name = input().value.trim() || plan.name;
            const result = d.act('setupRuler', plan);
            if (!result.ok) { this.ui.toast(result.reason); return; }
            this.ui.hideModal('setup-modal');
            SaveGame.save(d);
            this.game.loop.updateTopBarUI();
            done();
        };
        this.ui.showModal('setup-modal');
        document.getElementById('setup-go').focus({ preventScroll: true });
    }

    // --- значок правителя в строке советника ---------------------------------------
    static chip(d, esc) {
        const r = Ruler.of(d, d.playerCountry);
        if (!r || d.gameOver) return '';
        const alarm = r.plot && r.plot.known, free = Ruler.canAct(d, r) && !r.fresh;
        return `<button type="button" class="tip ruler-chip ${alarm ? 'bad' : ''}" data-tip="ruler" aria-label="${esc(r.me.name)}: двор и семья. Авторитет ${r.authority}, здоровье ${r.health}">
            ${Portrait.svg(r.me, { role: 'ruler', mood: r.authority < 35 ? -0.4 : 0.4, size: 34 })}
            <span class="chip-stats"><span>👑 ${r.authority}</span><span class="${r.health < 35 ? 'neg' : ''}">❤️ ${r.health}</span></span>${alarm ? '<span>🗡️ Заговор!</span>' : free ? '<i class="chip-dot" title="Есть время на дело"></i>' : ''}</button>`;
    }

    // --- двор ----------------------------------------------------------------------------
    show() {
        const r = this.ruler;
        if (!r) return;
        if (r.fresh) { this.setup(() => this.show()); return; }
        this.render();
        this.ui.showModal('ruler-modal');
    }

    render() {
        const d = this.data, cc = d.playerCountry, c = d.countries[cc], r = this.ruler, o = ORIGINS[r.me.origin];
        const free = Ruler.canAct(d, r), off = free ? '' : 'disabled';
        const plot = r.plot && r.plot.known ? r.plot : null;
        const lead = plot && plot.lead !== null ? Ruler.find(r, plot.lead) : null;
        const tax = Math.round(Ruler.bonus(d, cc, 'tax') * 100), att = Math.round(Ruler.bonus(d, cc, 'attack') * 100), loy = Math.round(Ruler.bonus(d, cc, 'loyalty') * 100), inf = Ruler.bonus(d, cc, 'influence');
        const sign = n => (n > 0 ? `+${n}` : String(n).replace('-', '−'));
        const week = (kind, icon, title, text, extra = '') => `<button type="button" class="diplo-act" data-court="${kind}" ${off || extra}><span class="da-icon">${icon}</span><span class="da-text"><b>${title}</b><small>${text}</small></span></button>`;
        const feast = Ruler.cost(d, cc, RULER.FEAST_WEEKS);
        const line = r.line.slice().reverse().map(p => `<div class="rl-past">${Portrait.svg(p, { role: 'ruler', mood: 0, size: 40 })}<span><b>${this.e(p.name)}</b><small>${p.to - p.from} ход. у власти · ${Ruler.DEATHS[p.how]}</small></span></div>`).join('');
        document.getElementById('ruler-content').innerHTML = `
            <div class="rl-hero">${Portrait.svg(r.me, { role: 'ruler', mood: r.authority < 35 ? -0.4 : r.health < 35 ? 0 : 0.5, size: 104 })}
                <div class="rl-who"><h3>${this.e(r.me.name)}</h3><p>${r.me.age} · ${o.icon} ${o.name.toLowerCase()} · у власти ${d.turn - r.since} ход.</p>
                ${RulerUI.bar('👑 Авторитет', r.authority)}${RulerUI.bar('❤️ Здоровье', r.health)}</div></div>
            <div class="rl-effects">${[[`налоги ${sign(tax)}%`, tax], [`атака ${sign(att)}%`, att], [`лояльность ${sign(loy)}%`, loy], [`влияние ${sign(inf)}`, inf]].filter(x => x[1]).map(x => `<span class="${x[1] < 0 ? 'neg' : ''}">${x[0]}</span>`).join('')}</div>
            ${plot ? `<div class="rl-plot"><b>🗡️ ${plot.kind === 'foreign' ? `Покушение готовит ${this.e(d.countries[plot.from].name)}` : 'Против вас заговор'}</b>
                <p>${lead ? `Во главе — ${this.e(lead.name)}. ` : ''}${plot.kind === 'foreign' ? 'Мир или сильная разведка снимут угрозу.' : 'Арестуйте, подкупите или верните доверие.'}</p>${RulerUI.bar('Готовность удара', plot.power, plot.power > 60 ? 'bad' : 'warn')}
                ${plot.kind === 'foreign' ? `<button type="button" class="mini-btn" data-court="hunt" ${off}>🕵️ Искать стрелка · дело недели</button>` : ''}</div>` : ''}
            <div class="section-title">Дело недели · ${free ? 'выберите одно' : 'уже занято, новое — через ход'}</div>
            <div class="rl-week">
                ${week('speech', '📣', 'Речь на площади', `авторитет +${RULER.ACT_SPEECH + (r.me.origin === 'tribune' ? 2 : 0)}, лояльность +2%, здоровье −4`)}
                ${week('feast', '🥂', 'Приём во дворце', `верность всех +${RULER.ACT_FEAST}, здоровье −5 · ${Ruler.feastWait(d, r) ? `через ${Ruler.feastWait(d, r)} ход.` : this.ui.money(feast)}`, c.money < feast || Ruler.feastWait(d, r) ? 'disabled' : '')}
                ${week('rest', '🌲', 'Неделя отдыха', `здоровье +${RULER.ACT_REST}`)}
            </div>
            <div class="section-title">Двор</div>${r.court.map(p => this.person(p, r, free)).join('')}
            <div class="section-title">Семья</div>${r.family.map(p => this.person(p, r, free)).join('') || '<p class="muted">Рядом никого нет.</p>'}
            ${r.heir === null ? '<p class="hint neg">Наследника нет. Если с вами что-то случится, власть возьмёт кто-то из двора.</p>' : ''}
            ${line ? `<div class="section-title">Кто правил до вас</div>${line}` : ''}`;
    }

    person(p, r, free) {
        const d = this.data, cc = d.playerCountry, loyalty = Ruler.shown(r, p, d.turn), mood = Ruler.mood(loyalty), heir = r.heir === p.id;
        const traitor = r.plot && r.plot.known && r.plot.members.includes(p.id);
        const open = this.open === p.id, gift = Ruler.cost(d, cc, RULER.GIFT_WEEKS), wait = RULER.GIFT_GAP - (d.turn - p.gifted);
        const act = (kind, text, off = false, cls = '') => `<button type="button" class="mini-btn ${cls}" data-court="${kind}" data-id="${p.id}" ${off ? 'disabled' : ''}>${text}</button>`;
        const c = d.countries[cc];
        const actions = !open ? '' : `<div class="rl-acts">
            ${act('talk', '💬 Поговорить<small>верность вырастет · дело недели</small>', !free)}
            ${p.age >= 16 ? act('watch', '🔍 Проследить<small>узнать правду · дело недели</small>', !free) : ''}
            ${act('gift', `🎁 Подарок<small>${wait > 0 ? `через ${wait} ход.` : this.ui.money(gift)}</small>`, wait > 0 || c.money < gift)}
            ${p.rel && p.rel !== 'spouse' ? act('heir', `👑 ${heir ? 'Наследник' : 'Сделать наследником'}<small>${heir ? 'уже назначен' : p.age < RULER.HEIR_AGE ? 'ещё слишком мал' : 'прежний обидится'}</small>`, heir || p.age < RULER.HEIR_AGE) : ''}
            ${p.post ? act('replace', `🔁 Заменить<small>${RULER.REPLACE_INFLUENCE} влияния</small>`, c.influence < RULER.REPLACE_INFLUENCE) : ''}
            ${p.age >= 16 ? act('arrest', '⛓️ Арестовать<small>ошибка дорого стоит</small>', false, 'danger') : ''}</div>`;
        const role = p.post ? `${POSTS[p.post].icon} ${POSTS[p.post].name}` : `${Ruler.role(p)}${heir ? ' · 👑 наследник' : ''}${p.wed ? ` · 💍 ${this.e(d.countries[p.wed].name)}` : ''}`;
        return `<div class="rl-person ${open ? 'open' : ''} ${traitor ? 'traitor' : ''}"><button type="button" class="rl-head" data-court="open" data-id="${p.id}" aria-expanded="${open}">
                ${Portrait.svg(p, { role: p.post || 'family', mood: traitor ? -1 : mood[2], size: 60 })}
                <span class="rl-text"><b>${this.e(p.name)}${traitor ? ' 🗡️' : ''}</b><small>${role}</small>
                    <small>${p.age} · ${Ruler.temper(p).toLowerCase()} · <i title="Способности">${'★'.repeat(p.skill)}${'☆'.repeat(3 - p.skill)}</i>${p.post ? ` · ${POSTS[p.post].effect(p)}` : ''}</small>
                    <span class="rl-loyal ${mood[3]}"><i><b style="width:${loyalty}%"></b></i>${Ruler.g(p, mood[0], mood[1])}</span></span>
                <span class="rl-arrow">${open ? '▾' : '▸'}</span></button>${actions}</div>`;
    }

    click(btn) {
        const d = this.data, kind = btn.dataset.court, id = btn.dataset.id === undefined ? null : +btn.dataset.id;
        const box = document.querySelector('#ruler-content'), top = box.scrollTop;
        const redraw = () => { this.render(); box.scrollTop = top; };
        if (kind === 'open') { this.open = this.open === id ? null : id; redraw(); box.querySelector(`[data-court="open"][data-id="${id}"]`)?.focus({ preventScroll: true }); return; }
        const p = id === null ? null : Ruler.find(this.ruler, id);
        if (p && kind === 'arrest' && !confirm(`Арестовать: ${p.name}? Если улик нет, авторитет упадёт на ${RULER.WRONG_ARREST}, а двор испугается.`)) return;
        if (p && kind === 'replace' && !confirm(`Отправить в отставку: ${p.name}?`)) return;
        const face = p ? { ...p } : { ...this.ruler.me };
        const result = d.act('courtAction', kind, id);
        if (!result.ok) { this.ui.toast(result.reason); return; }
        redraw();
        SaveGame.save(d);
        this.game.loop.updateTopBarUI();
        this.ui.haptic(20);
        const tone = result.guilty === undefined ? null : result.guilty;
        this.showResult({ person: { face, role: p ? (p.post || 'family') : 'ruler', name: face.name, sub: p ? Ruler.role(p) : 'Вы', mood: tone === null ? 0.6 : -1 }, icon: { rest: '🌲', speech: '📣', feast: '🥂', talk: '💬', watch: '🔍', gift: '🎁', heir: '👑', replace: '🔁', arrest: '⛓️', hunt: '🕵️' }[kind], text: result.text, good: tone }, () => this.show());
    }

    // --- сцена -----------------------------------------------------------------------------
    stage(s) {
        return `<div class="sc-stage">${Portrait.svg(s.person.face, { role: s.person.role, mood: s.person.mood, size: 168 })}
            <div class="sc-name"><b>${this.e(s.person.name)}</b><span>${this.e(s.person.sub)}</span></div></div>`;
    }

    showScene(s, answer, done) {
        const modal = document.getElementById('scene-modal'), box = document.getElementById('scene-content');
        modal.classList.toggle('dark', s.dark);
        document.getElementById('scene-title').textContent = `${s.icon} ${s.title}`;
        box.innerHTML = `${this.stage(s)}<p class="sc-text">${this.e(s.text)}</p>
            <div class="sc-options">${s.options.map((o, i) => `<button type="button" class="sc-option ${o.danger ? 'danger' : ''}" data-choice="${i}" ${o.blocked ? 'disabled' : ''}><b>${this.e(o.label)}</b><small>${this.e(o.hint)}</small></button>`).join('')}</div>`;
        box.onclick = e => {
            const b = e.target.closest('[data-choice]');
            if (!b || b.disabled) return;
            box.onclick = null;
            const result = answer(+b.dataset.choice);
            if (!result.summary) { this.ui.hideModal('scene-modal'); done(); return; }
            this.showResult({ ...s, text: result.summary, good: result.good }, done);
        };
        this.ui.showModal('scene-modal');
        box.scrollTop = 0;
        this.ui.haptic(s.dark ? 60 : 25);
    }

    // Чем кончилось: тот же человек, итог и «Дальше».
    showResult(s, done) {
        const modal = document.getElementById('scene-modal'), box = document.getElementById('scene-content');
        this.ui.hideModal('ruler-modal');
        modal.classList.toggle('dark', !!s.dark);
        document.getElementById('scene-title').textContent = `${s.icon || ''} ${s.title || 'Итог'}`;
        const mark = s.good === true ? '<div class="sc-mark good">Удалось</div>' : s.good === false ? '<div class="sc-mark bad">Сорвалось</div>' : '';
        box.innerHTML = `${this.stage(s)}${mark}<p class="sc-text">${this.e(s.text)}</p><div class="sc-options"><button type="button" class="sc-option next" data-next><b>Дальше</b></button></div>`;
        box.onclick = e => {
            if (!e.target.closest('[data-next]')) return;
            box.onclick = null;
            this.ui.hideModal('scene-modal');
            done();
        };
        this.ui.showModal('scene-modal');
        box.querySelector('[data-next]').focus({ preventScroll: true });
    }
}
