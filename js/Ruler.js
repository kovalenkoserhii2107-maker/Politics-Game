// =====================================================================
// ПРАВИТЕЛЬ И ЕГО ДВОР
//
// Игрок — не карта, а человек: имя, прошлое, авторитет и здоровье. Рядом
// четыре министра и семья. Каждый со своим характером и верностью. Обиженные
// сговариваются: заговор зреет тайно, его можно раскрыть, купить, сломать
// арестом — или однажды ночью увидеть танки у дворца. Правитель погиб —
// партия продолжается за наследника, а если его нет — за того, кто взял
// власть.
//
// Есть только у людей (d.humans). Случайность — из своего датчика r.seed:
// в сетевой игре команда гостя на сервере даёт тот же исход, что он увидел.
// Сцены с выбором — в Court.js, окно двора — в RulerUI.js.
// =====================================================================
const RULER = {
    ACT_REST: 14, ACT_SPEECH: 6, ACT_SPEECH_LOYALTY: 0.02, ACT_FEAST: 6, ACT_TALK: 10,
    FEAST_WEEKS: 0.4, FEAST_GAP: 5, GIFT_WEEKS: 0.3, GIFT: 16, GIFT_GAP: 4,
    REPLACE_INFLUENCE: 8,
    WRONG_ARREST: 10,           // авторитет за арест невиновного
    PLOT_FROM: 4,               // раньше этого хода заговоров не бывает
    PLOT_LOYALTY: 40,           // ниже этой верности человек готов к заговору
    PLOT_GAP: 8,                // спокойных ходов после раскрытого заговора
    LINE_MAX: 12,
    HEIR_AGE: 8,
};

const ORIGINS = {
    soldier: { name: 'Военный', icon: '🎖️', text: 'Атака ваших войск +5%', attack: 0.05 },
    tycoon: { name: 'Предприниматель', icon: '💼', text: 'Налоги +5%', tax: 0.05 },
    diplomat: { name: 'Дипломат', icon: '🕊️', text: 'Влияние +1 за ход', influence: 1 },
    tribune: { name: 'Народный лидер', icon: '📣', text: 'Лояльность областей +4%', loyalty: 0.04 },
    spy: { name: 'Разведчик', icon: '🕶️', text: 'Чаще раскрываете заговоры', insight: 0.15 },
};

const POSTS = {
    war: { name: 'Министр обороны', icon: '⚔️', per: 0.02, effect: p => `атака и оборона +${p.skill * 2}%` },
    finance: { name: 'Министр финансов', icon: '💰', per: 0.02, effect: p => `налоги +${p.skill * 2}%` },
    security: { name: 'Глава спецслужб', icon: '🕵️', per: 0, effect: p => `раскрытие заговоров: ${['слабо', 'средне', 'отлично'][p.skill - 1]}` },
    foreign: { name: 'Министр иностранных дел', icon: '🌍', per: 0, effect: p => (p.skill > 1 ? `влияние +${p.skill - 1} за ход` : 'влияния не прибавляет') },
};

// base — к какой верности человек тянется сам по себе
const TEMPERS = {
    loyal: { name: 'Преданный', base: 14 },
    honest: { name: 'Честный', base: 4 },
    merry: { name: 'Весельчак', base: 2 },
    greedy: { name: 'Жадный', base: -5 },
    cunning: { name: 'Хитрый', base: -8 },
    ambitious: { name: 'Честолюбивый', base: -13 },
};
const TEMPERS_F = { loyal: 'Преданная', honest: 'Честная', merry: 'Весёлая', greedy: 'Жадная', cunning: 'Хитрая', ambitious: 'Честолюбивая' };
const KIN = { spouse: ['Муж', 'Жена'], child: ['Сын', 'Дочь'], sibling: ['Брат', 'Сестра'], nephew: ['Племянник', 'Племянница'] };

class Ruler {
    static of(d, cc) { return (d.rulers && d.rulers[cc]) || null; }

    static rnd(r) { const [s, v] = People.next(r.seed); r.seed = s; return v; }
    static pick(r, list) { return list[Math.floor(Ruler.rnd(r) * list.length)]; }
    static clamp(n, lo = 0, hi = 100) { return Math.max(lo, Math.min(hi, Math.round(n))); }

    static init(d) {
        d.rulers = {};
        for (const cc of d.humans) if (d.countries[cc]) d.rulers[cc] = Ruler.create(cc, Math.floor(Math.random() * 4294967296));
    }

    // Игрок перешёл к другой стране: её правителем становится тот, кто и так
    // был у власти, — имя и лицо можно сменить в знакомстве. Вернулся в
    // прежнюю страну — там всё те же люди.
    static takeOver(d, cc) {
        let r = Ruler.of(d, cc);
        if (!r) {
            const leader = Ruler.leader(d, cc);
            r = d.rulers[cc] = Ruler.create(cc, Math.floor(Math.random() * 4294967296), leader);
            r.since = d.turn;
        }
        r.lands = -1;
        r.calm = d.turn;
        return r;
    }

    static create(cc, seed, leader = null) {
        const r = { seed: seed >>> 0, next: 1, fresh: true, since: 0, acted: -1, authority: 60, health: 90, heir: null, plot: null, calm: 0, lands: -1, recent: [], line: [] };
        const rnd = () => Ruler.rnd(r);
        const me = People.make(cc, rnd, { age: 38 + Math.floor(rnd() * 18) });
        r.me = { ...me, ...(leader || {}), origin: Ruler.pick(r, Object.keys(ORIGINS)) };
        r.court = Object.keys(POSTS).map(post => Ruler.person(cc, r, { post }));
        r.pool = Object.keys(POSTS).map(post => Ruler.person(cc, r, { post }));
        r.family = [];
        Ruler.makeFamily(cc, r);
        return r;
    }

    static person(cc, r, extra = {}) {
        const rnd = () => Ruler.rnd(r);
        const p = People.make(cc, rnd, extra);
        const tempers = Object.keys(TEMPERS);
        const roll = rnd();
        return { id: r.next++, name: p.name, surname: p.surname, sex: p.sex, age: p.age, look: p.look, tone: p.tone, dark: p.dark,
            temper: tempers[Math.floor(rnd() * tempers.length)], skill: roll < 0.4 ? 1 : roll < 0.8 ? 2 : 3,
            loyalty: 50 + Math.floor(rnd() * 25), gifted: -9, seen: -9, ...(extra.post ? { post: extra.post } : {}), ...(extra.rel ? { rel: extra.rel } : {}) };
    }

    static makeFamily(cc, r) {
        const me = r.me, rnd = () => Ruler.rnd(r);
        r.family = r.family.filter(p => p.rel !== 'spouse' && p.rel !== 'child');
        if (cc === 'VA') {      // у главы Ватикана вместо детей — племянники
            for (let i = 0; i < 2; i++) r.family.push(Ruler.person(cc, r, { rel: 'nephew', age: 20 + Math.floor(rnd() * 15) }));
        } else {
            r.family.push(Ruler.person(cc, r, { rel: 'spouse', sex: me.sex === 'm' ? 'f' : 'm', age: Math.max(21, me.age - 6 + Math.floor(rnd() * 9)), surname: me.surname }));
            const n = me.age < 26 ? 0 : 1 + Math.floor(rnd() * 3);
            for (let i = 0; i < n; i++) r.family.push(Ruler.person(cc, r, { rel: 'child', surname: me.surname, age: Math.max(1, Math.min(me.age - 21, 8 + Math.floor(rnd() * 20))) }));
        }
        for (const p of r.family) p.loyalty = Math.min(100, p.loyalty + 15);
        const heirs = Ruler.heirs(r);
        r.heir = heirs.length ? heirs[0].id : null;
    }

    // --- кто есть кто ---------------------------------------------------------
    static all(r) { return [...r.court, ...r.family]; }
    static find(r, id) { return Ruler.all(r).find(p => p.id === id) || null; }
    static post(r, post) { return r.court.find(p => p.post === post) || null; }
    // править можно с HEIR_AGE лет: за малого правит совет, и авторитет ниже
    static heirs(r) { return r.family.filter(p => p.rel !== 'spouse' && p.age >= RULER.HEIR_AGE).sort((a, b) => b.age - a.age); }
    static role(p) {
        if (p.post) return POSTS[p.post].name;
        return KIN[p.rel][p.sex === 'f' ? 1 : 0];
    }
    static temper(p) { return p.sex === 'f' ? TEMPERS_F[p.temper] : TEMPERS[p.temper].name; }
    static g(p, m, f) { return p.sex === 'f' ? f : m; }

    // Заговорщик улыбается: пока за ним не проследили, верность кажется высокой.
    static shown(r, p, turn) {
        const hides = r.plot && !r.plot.known && r.plot.members.includes(p.id) && turn - p.seen > 3;
        return hides ? Math.max(p.loyalty, 58 + (p.id * 7) % 14) : p.loyalty;
    }
    static mood(loyalty) {
        return loyalty >= 80 ? ['предан вам', 'предана вам', 1, 'good'] : loyalty >= 60 ? ['верен', 'верна', 0.6, 'good']
            : loyalty >= 40 ? ['колеблется', 'колеблется', 0.1, ''] : loyalty >= 22 ? ['недоволен', 'недовольна', -0.6, 'warn'] : ['ненавидит вас', 'ненавидит вас', -1, 'bad'];
    }

    // Правитель любой страны: у компьютерных стран — вымышленный и всегда один и тот же.
    static leader(d, cc) {
        const r = Ruler.of(d, cc);
        if (r) return { ...r.me, human: d.isHuman(cc) };
        if (!Ruler.cache) Ruler.cache = {};
        if (!Ruler.cache[cc]) {
            let s = People.hash('leader' + cc);
            const rnd = () => { const [n, v] = People.next(s); s = n; return v; };
            Ruler.cache[cc] = People.make(cc, rnd, { age: 40 + Math.floor(rnd() * 32) });
        }
        return Ruler.cache[cc];
    }

    // --- что это даёт стране -----------------------------------------------------
    static bonus(d, cc, key) {
        const r = Ruler.of(d, cc);
        if (!r) return 0;
        let sum = ORIGINS[r.me.origin][key] || 0;
        const at = post => { const p = Ruler.post(r, post); return p ? p.skill : 0; };
        if (key === 'attack' || key === 'defense') sum += at('war') * POSTS.war.per;
        if (key === 'tax') sum += at('finance') * POSTS.finance.per;
        if (key === 'influence') sum += Math.max(0, at('foreign') - 1);
        if (key === 'loyalty') sum += (r.authority - 60) / 60 * 0.06;
        return sum;
    }

    // --- изменения -----------------------------------------------------------------
    static authority(r, n) { r.authority = Ruler.clamp(r.authority + n); }
    static health(r, n) { r.health = Ruler.clamp(r.health + n); }
    static loyal(p, n) { if (p) p.loyalty = Ruler.clamp(p.loyalty + n); }
    static everyone(r, n, except = null) { for (const p of r.court) if (p !== except) Ruler.loyal(p, n); }
    static say(d, cc, message, type = 'ruler') { d.diploEvents.push({ type, for: cc, message }); }

    static drop(r, id) {
        r.court = r.court.filter(p => p.id !== id);
        r.family = r.family.filter(p => p.id !== id);
        if (r.heir === id) { const h = Ruler.heirs(r); r.heir = h.length ? h[0].id : null; }
        if (r.plot) {
            r.plot.members = r.plot.members.filter(x => x !== id);
            if (r.plot.lead === id) r.plot.lead = r.plot.members[0] ?? null;
        }
    }

    // Место освободилось — приходит кандидат из запаса.
    static fill(cc, r, post) {
        const at = r.pool.findIndex(p => p.post === post);
        const p = at >= 0 ? r.pool.splice(at, 1)[0] : Ruler.person(cc, r, { post });
        r.court = r.court.filter(x => x.post !== post);
        r.court.push(p);
        r.court.sort((a, b) => Object.keys(POSTS).indexOf(a.post) - Object.keys(POSTS).indexOf(b.post));
        r.pool.push(Ruler.person(cc, r, { post }));
        return p;
    }

    static endPlot(d, r) { r.plot = null; r.calm = d.turn; }

    // --- команды игрока -----------------------------------------------------------
    static setup(d, cc, { name, sex, look, origin } = {}) {
        const r = Ruler.of(d, cc);
        if (!r || !r.fresh || d.gameOver) return { ok: false, reason: 'Правитель уже выбран' };
        name = String(name || '').replace(/[<>&"'`]/g, '').replace(/\s+/g, ' ').trim().slice(0, 28);
        if (!name || !['m', 'f'].includes(sex) || !Object.hasOwn(ORIGINS, origin) || !Number.isInteger(look) || look < 0 || look > 1e9) return { ok: false, reason: 'Проверьте имя' };
        const swap = sex !== r.me.sex, words = name.split(' ');
        const surname = People.group(cc).family ? words[0] : words.at(-1);
        Object.assign(r.me, { name, sex, look, origin, surname });
        r.fresh = false;
        r.since = d.turn;
        if (swap) Ruler.makeFamily(cc, r);
        return { ok: true };
    }

    static feastWait(d, r) { return r.feast === undefined ? 0 : Math.max(0, RULER.FEAST_GAP - (d.turn - r.feast)); }
    static canAct(d, r) { return !d.gameOver && r.acted !== d.turn; }

    // Дело недели — одно за ход; подарок, замена, арест и наследник — сверх него.
    static action(d, cc, kind, id) {
        const r = Ruler.of(d, cc), c = d.countries[cc];
        if (!r || d.gameOver || !c.alive) return { ok: false, reason: 'Нельзя' };
        const p = id === undefined || id === null ? null : Ruler.find(r, id);
        const weekly = ['rest', 'speech', 'feast', 'talk', 'watch', 'hunt'].includes(kind);
        if (weekly && r.acted === d.turn) return { ok: false, reason: 'На этой неделе вы уже заняты. Следующее дело — через ход' };
        if (['talk', 'watch', 'gift', 'arrest', 'replace', 'heir'].includes(kind) && !p) return { ok: false, reason: 'Этого человека больше нет рядом' };
        const done = text => { if (weekly) r.acted = d.turn; return { ok: true, text }; };

        if (kind === 'rest') { Ruler.health(r, RULER.ACT_REST); return done(`Неделя в загородном доме. Здоровье +${RULER.ACT_REST}`); }
        if (kind === 'speech') {
            Ruler.health(r, -4);
            if (Ruler.rnd(r) < (r.authority < 35 ? 0.35 : 0.12)) { Ruler.authority(r, -3); return done('Вы запнулись, и ролик разошёлся по сети. Авторитет −3'); }
            const gain = RULER.ACT_SPEECH + (r.me.origin === 'tribune' ? 2 : 0);
            Ruler.authority(r, gain);
            Ev.loyalty(d, cc, RULER.ACT_SPEECH_LOYALTY);
            return done(`Площадь аплодирует стоя. Авторитет +${gain}, лояльность областей +2%`);
        }
        if (kind === 'feast') {
            const wait = Ruler.feastWait(d, r);
            if (wait > 0) return { ok: false, reason: `Гости ещё не отдохнули: приём — через ${wait} ход.` };
            const cost = Ruler.cost(d, cc, RULER.FEAST_WEEKS);
            if (c.money < cost) return { ok: false, reason: 'Недостаточно средств' };
            c.money -= cost;
            r.feast = d.turn;
            Ruler.health(r, -5);
            for (const x of Ruler.all(r)) Ruler.loyal(x, x.temper === 'merry' ? 11 : RULER.ACT_FEAST);
            if (r.plot && !r.plot.known && r.plot.members.length && Ruler.rnd(r) < 0.2) {
                r.plot.known = true;
                return done('Приём удался, верность двора выросла. А под утро кто-то разболтался: против вас зреет заговор!');
            }
            return done(`Приём удался: верность двора +${RULER.ACT_FEAST}, здоровье −5`);
        }
        if (kind === 'hunt') {
            if (!r.plot || r.plot.kind !== 'foreign' || !r.plot.known) return { ok: false, reason: 'Искать некого' };
            const chief = Ruler.post(r, 'security');
            if (Ruler.rnd(r) < 0.35 + 0.15 * (chief ? chief.skill : 0) + Ruler.insight(r)) { Ruler.endPlot(d, r); Ruler.authority(r, 5); return done('Стрелка взяли в съёмной квартире с видом на площадь. Авторитет +5'); }
            r.plot.power = Ruler.clamp(r.plot.power - 20);
            return done('Квартира пуста, но кофе ещё тёплый. Им придётся начинать заново');
        }
        if (kind === 'talk') {
            const gain = p.rel ? 15 : p.temper === 'cunning' ? 6 : RULER.ACT_TALK;
            Ruler.loyal(p, gain);
            return done(`${p.name}: разговор по душам, верность выросла`);
        }
        if (kind === 'watch') return done(Ruler.watch(d, r, p));
        if (kind === 'gift') {
            if (d.turn - p.gifted < RULER.GIFT_GAP) return { ok: false, reason: `Новый подарок — через ${RULER.GIFT_GAP - (d.turn - p.gifted)} ход.` };
            const cost = Ruler.cost(d, cc, RULER.GIFT_WEEKS);
            if (c.money < cost) return { ok: false, reason: 'Недостаточно средств' };
            c.money -= cost;
            p.gifted = d.turn;
            if (p.temper === 'honest' && p.post) { Ruler.loyal(p, -5); return done(`${p.name} ${Ruler.g(p, 'вернул', 'вернула')} подарок: «Я служу не за это». Верность упала`); }
            Ruler.loyal(p, p.temper === 'greedy' ? 26 : RULER.GIFT);
            return done(p.temper === 'greedy' ? `${p.name} ${Ruler.g(p, 'сияет', 'сияет')}: подарок пришёлся очень кстати` : `${p.name} благодарит за подарок, верность выросла`);
        }
        if (kind === 'arrest') return Ruler.arrest(d, cc, r, p);
        if (kind === 'replace') {
            if (!p.post) return { ok: false, reason: 'Семью не увольняют' };
            if (c.influence < RULER.REPLACE_INFLUENCE) return { ok: false, reason: `Нужно ${RULER.REPLACE_INFLUENCE} влияния` };
            c.influence -= RULER.REPLACE_INFLUENCE;
            const post = p.post;
            Ruler.drop(r, p.id);
            const next = Ruler.fill(cc, r, post);
            for (const x of r.court) if (x !== next) Ruler.loyal(x, -2);
            if (r.plot && !r.plot.members.length) Ruler.endPlot(d, r);
            return done(`${next.name} — новый ${POSTS[post].name.toLowerCase()}`);
        }
        if (kind === 'heir') {
            if (r.heir === p.id || !Ruler.heirs(r).includes(p)) return { ok: false, reason: p.age < RULER.HEIR_AGE ? 'Ещё слишком мал для трона' : 'Нельзя' };
            const old = Ruler.find(r, r.heir);
            Ruler.loyal(old, -15);
            Ruler.loyal(p, 12);
            r.heir = p.id;
            return done(`Наследник теперь — ${p.name}${old ? `. ${old.name} ${Ruler.g(old, 'обижен', 'обижена')}` : ''}`);
        }
        return { ok: false, reason: 'Нельзя' };
    }

    static cost(d, cc, weeks) { return Math.max(1e5, Math.round(Ev.week(d, cc) * weeks / 1e5) * 1e5); }

    // Слежка. Если спецслужбами руководит заговорщик, он доложит, что всё чисто.
    static watch(d, r, p) {
        const chief = Ruler.post(r, 'security'), plot = r.plot;
        const crooked = plot && chief && plot.members.includes(chief.id) && p !== chief;
        const chance = 0.45 + 0.17 * (chief ? chief.skill : 0) + Ruler.insight(r);
        if (plot && plot.members.includes(p.id) && !crooked && Ruler.rnd(r) < chance) {
            plot.known = true;
            p.seen = d.turn;
            return `Есть! ${p.name} тайно встречается с недовольными. Против вас зреет заговор`;
        }
        if (crooked) return `Спецслужбы докладывают: ${p.name} — вне подозрений. Доклад подозрительно короткий`;
        p.seen = d.turn;
        const mood = Ruler.mood(p.loyalty);
        return `${p.name}: ничего незаконного. На самом деле ${Ruler.g(p, mood[0], mood[1])}`;
    }

    static insight(r) { return ORIGINS[r.me.origin].insight || 0; }

    static arrest(d, cc, r, p) {
        const plot = r.plot, guilty = !!plot && plot.members.includes(p.id);
        const post = p.post;
        if (guilty) {
            const lead = plot.lead === p.id;
            Ruler.drop(r, p.id);
            if (post) Ruler.fill(cc, r, post);
            Ruler.authority(r, 8);
            if (lead || !plot.members.length) {
                const rest = plot.members.map(id => Ruler.find(r, id)).filter(Boolean);
                for (const x of rest) x.loyalty = Math.max(x.loyalty, 35);
                Ruler.endPlot(d, r);
                return { ok: true, guilty: true, text: `${p.name} под стражей. При обыске нашли план переворота. Заговор разгромлен, авторитет +8` };
            }
            plot.known = true;
            plot.power = Ruler.clamp(plot.power - 35);
            return { ok: true, guilty: true, text: `${p.name} под стражей и называет имена. Заговор ослаблен, но главный ещё на свободе. Авторитет +8` };
        }
        Ruler.drop(r, p.id);
        if (post) Ruler.fill(cc, r, post);
        Ruler.authority(r, -RULER.WRONG_ARREST);
        for (const x of Ruler.all(r)) Ruler.loyal(x, p.rel ? -14 : -8);
        return { ok: true, guilty: false, text: `${p.name} под стражей, но улик нет. ${p.rel ? 'Семья в ужасе' : 'Двор напуган'}: авторитет −${RULER.WRONG_ARREST}, верность остальных упала` };
    }

    // --- конец хода ----------------------------------------------------------------
    static endTurn(d, events) {
        for (const cc of d.humans) {
            const r = Ruler.of(d, cc), c = d.countries[cc];
            if (!r || !c.alive || !d.regionsByCountry[cc].length) continue;
            const add = message => events.push({ type: 'ruler', for: cc, message });
            c.influence = Math.min(RULES.INFLUENCE_MAX, c.influence + Ruler.bonus(d, cc, 'influence'));

            // авторитет: земли, казна и время
            const lands = d.regionsByCountry[cc].length;
            if (r.lands >= 0 && lands !== r.lands) Ruler.authority(r, lands > r.lands ? Math.min(6, 2 * (lands - r.lands)) : Math.max(-10, 3 * (lands - r.lands)));
            r.lands = lands;
            if (c.money < 0) Ruler.authority(r, -2);
            if (d.turn % 4 === 0 && r.authority !== 50) Ruler.authority(r, r.authority > 50 ? -1 : 1);

            // верность тянется к своей цели
            for (const p of Ruler.all(r)) {
                const goal = 52 + (r.authority - 50) * 0.5 + TEMPERS[p.temper].base + (p.rel ? 14 : 0) + (p.temper === 'greedy' && c.money < 0 ? -12 : 0);
                if (Math.abs(goal - p.loyalty) >= 1) Ruler.loyal(p, Math.sign(goal - p.loyalty) * (Math.abs(goal - p.loyalty) > 12 ? 2 : 1));
            }

            // раз в год (52 хода) все становятся старше
            if (d.turn > 0 && d.turn % 52 === 0) for (const p of [r.me, ...Ruler.all(r), ...r.pool]) p.age++;

            const war = d.enemiesOf(cc).length > 0;
            if (d.turn % (r.me.age > 60 || war ? 2 : 3) === 0) Ruler.health(r, -1);
            if (r.health <= 0 || (r.health < 20 && Ruler.rnd(r) < 0.05)) { Ruler.die(d, cc, 'illness'); continue; }
            if (r.health < 30) add(`🩺 ${r.me.name}: здоровье на пределе. Возьмите неделю отдыха.`);

            Ruler.plotTurn(d, cc, r, add);
        }
    }

    static plotTurn(d, cc, r, add) {
        const seat = d.seatOf(cc);
        const waiting = seat && seat.decisions.some(x => x.type === 'court');
        if (!r.plot) {
            if (d.turn < RULER.PLOT_FROM || d.turn - r.calm < RULER.PLOT_GAP) return;
            const angry = Ruler.all(r).filter(p => p.age >= 18 && p.loyalty < RULER.PLOT_LOYALTY).sort((a, b) => a.loyalty - b.loyalty);
            const enemies = d.enemiesOf(cc).filter(x => d.countries[x].alive);
            if (angry.length && Ruler.rnd(r) < 0.1 + 0.08 * angry.length + (angry[0].temper === 'ambitious' ? 0.1 : 0)) {
                r.plot = { kind: Ruler.rnd(r) < (angry[0].rel ? 0.85 : 0.35) ? 'poison' : 'coup', lead: angry[0].id, from: null, members: angry.slice(0, 3).map(p => p.id), power: 15, known: false };
                return;
            }
            // хитрым и честолюбивым для заговора мало обиды — хватит и случая
            const schemer = r.court.filter(p => ['ambitious', 'cunning'].includes(p.temper) && p.loyalty < 74);
            if (schemer.length && Ruler.rnd(r) < 0.02 * schemer.length) {
                const lead = Ruler.pick(r, schemer);
                Ruler.loyal(lead, -14);
                r.plot = { kind: Ruler.rnd(r) < 0.35 ? 'poison' : 'coup', lead: lead.id, from: null, members: [lead.id], power: 10, known: false };
            } else if (enemies.length && Ruler.rnd(r) < 0.03) {
                r.plot = { kind: 'foreign', lead: null, from: Ruler.pick(r, enemies), members: [], power: 40, known: false };
            }
            return;
        }
        const plot = r.plot;
        if (plot.kind === 'foreign') {
            if (!d.isAtWar(cc, plot.from) || !d.countries[plot.from].alive) { Ruler.endPlot(d, r); return; }
        } else {
            plot.members = plot.members.filter(id => Ruler.find(r, id));
            if (plot.lead === null || !Ruler.find(r, plot.lead)) plot.lead = plot.members[0] ?? null;
            // помирились — заговор распадается сам
            const lead = Ruler.find(r, plot.lead);
            if (!lead || lead.loyalty >= 62) { Ruler.endPlot(d, r); if (plot.known) add('🕊️ Заговорщики передумали: заговор распался сам собой.'); return; }
            const more = Ruler.all(r).find(p => p.age >= 18 && p.loyalty < 34 && !plot.members.includes(p.id));
            if (more && plot.members.length < 4) plot.members.push(more.id);
        }
        const skill = plot.members.reduce((s, id) => s + (Ruler.find(r, id) || { skill: 0 }).skill, 0) || 2;
        plot.power = Ruler.clamp(plot.power + (7 + skill * 1.6 + Ruler.rnd(r) * 6) * (plot.known ? 0.6 : 1));
        const chief = Ruler.post(r, 'security');
        if (!plot.known && chief && !plot.members.includes(chief.id) && Ruler.rnd(r) < 0.05 + 0.07 * chief.skill + Ruler.insight(r)) {
            plot.known = true;
            add(plot.kind === 'foreign' ? `🕵️ ${chief.name}: разведка страны ${d.countries[plot.from].name} готовит на вас покушение!`
                : `🕵️ ${chief.name}: против вас зреет заговор! Откройте «Правителя» и решите, что делать.`);
        } else if (!plot.known && plot.power > 55 && Ruler.rnd(r) < 0.35) add(Ruler.pick(r, ['🌫️ Во дворце шепчутся и замолкают, когда вы входите.', '🌫️ Вашу машину вчера вели до самого дома.', '🌫️ Кто-то рылся в вашем кабинете.']));
        if (plot.power >= 100 && !waiting && seat) {
            const scene = { coup: 'coup', poison: 'poison', foreign: 'sniper' }[plot.kind];
            seat.decisions.push({ type: 'court', from: cc, scene, ctx: plot.kind === 'foreign' ? { land: plot.from } : { who: plot.lead } });
            add({ coup: '🚨 Ночью к дворцу подошли танки!', poison: '🍷 За ужином что-то не так…', sniper: '' }[scene] || '🎯 На площади замечен чужой человек на крыше.');
        }
    }

    // --- смерть и наследование ------------------------------------------------------
    // how: illness | coup | poison | bullet. Возвращает, кто теперь правит.
    static die(d, cc, how) {
        const r = Ruler.of(d, cc), c = d.countries[cc], old = r.me;
        const plot = r.plot, plotters = plot ? plot.members.map(id => Ruler.find(r, id)).filter(Boolean) : [];
        const lead = plot ? Ruler.find(r, plot.lead) : null;
        r.line.push({ name: old.name, sex: old.sex, age: old.age, look: old.look, tone: old.tone, dark: old.dark || 0, from: r.since, to: d.turn, how });
        if (r.line.length > RULER.LINE_MAX) r.line.shift();
        // наследник из числа заговорщиков взял своё; прочие — по завещанию, потом по старшинству
        let heir = lead && lead.rel && lead.rel !== 'spouse' ? lead : Ruler.find(r, r.heir);
        if (heir && !Ruler.heirs(r).includes(heir)) heir = null;
        const usurper = heir ? null : lead && lead.post ? lead : r.court.slice().sort((a, b) => b.skill - a.skill || b.loyalty - a.loyalty)[0];
        const next = heir || usurper;
        const { loyalty, name, sex, age, look, tone, dark, surname } = next;
        r.me = { name, sex, age, look, tone, dark, surname: surname || name.split(' ').at(-1),
            origin: next.post ? { war: 'soldier', finance: 'tycoon', security: 'spy', foreign: 'diplomat' }[next.post] : Ruler.pick(r, Object.keys(ORIGINS)) };
        const post = next.post;
        Ruler.drop(r, next.id);
        if (heir) {
            for (const p of r.family) p.rel = p.rel === 'child' ? 'sibling' : p.rel;
            r.family = r.family.filter(p => p.rel !== 'spouse');
        } else {
            r.family = [];
            Ruler.makeFamily(cc, r);
            if (post) Ruler.fill(cc, r, post);
        }
        const left = Ruler.heirs(r);
        r.heir = left.length ? left[0].id : null;
        r.authority = heir ? Ruler.clamp(34 + next.skill * 6 + (loyalty - 50) * 0.1 - (age < 18 ? 12 : 0)) : 42;
        r.health = age < 40 ? 95 : 85;
        r.since = d.turn;
        r.acted = -1;
        Ruler.endPlot(d, r);
        Ev.loyalty(d, cc, -0.06);
        if (c.money > 0) c.money = Math.round(c.money * 0.93);
        const seat = d.seatOf(cc);
        const guilty = plotters.filter(p => p.id !== next.id && Ruler.find(r, p.id)).map(p => p.id);
        if (seat) {
            seat.decisions = seat.decisions.filter(x => x.type !== 'court');
            seat.decisions.push({ type: 'court', from: cc, scene: 'succession', ctx: { how: Object.keys(Ruler.DEATHS).indexOf(how), kin: heir ? 1 : 0, ...(guilty.length ? { who: guilty[0] } : {}) } });
        }
        Ruler.say(d, cc, `⚰️ ${old.name} — ${Ruler.DEATHS[how]}. Страной правит ${r.me.name}.`);
        for (const other of d.humans) if (other !== cc) Ruler.say(d, other, `👑 ${c.name}: ${old.name} больше не у власти, теперь правит ${r.me.name}.`);
        return { heir: !!heir, name: r.me.name };
    }

    // --- сохранение --------------------------------------------------------------------
    static serialize(d) { return structuredClone(d.rulers || {}); }
    static restore(d, x) {
        d.rulers = structuredClone(x);
        for (const cc of d.humans) if (!d.rulers[cc] && d.countries[cc]) d.rulers[cc] = Ruler.create(cc, Math.floor(Math.random() * 4294967296));
    }

    static valid(x) {
        const obj = o => !!o && typeof o === 'object' && !Array.isArray(o), int = Number.isInteger, pct = n => int(n) && n >= 0 && n <= 100;
        const text = s => typeof s === 'string' && s.length > 0 && s.length <= 60 && !/[<>]/.test(s);
        const face = p => obj(p) && text(p.name) && ['m', 'f'].includes(p.sex) && int(p.age) && p.age >= 0 && p.age < 130 && int(p.look) && p.look >= 0 && int(p.tone) && p.tone >= 0 && p.tone < 6;
        const man = p => face(p) && int(p.id) && Object.hasOwn(TEMPERS, p.temper) && [1, 2, 3].includes(p.skill) && pct(p.loyalty) && int(p.gifted) && int(p.seen);
        return obj(x) && Object.entries(x).every(([cc, r]) => CountriesDB[cc] && obj(r) && int(r.seed) && int(r.next) && int(r.since) && int(r.acted) && int(r.calm) && int(r.lands) && pct(r.authority) && pct(r.health)
            && face(r.me) && Object.hasOwn(ORIGINS, r.me.origin)
            && [r.court, r.pool].every(list => Array.isArray(list) && list.length <= 8 && list.every(p => man(p) && Object.hasOwn(POSTS, p.post)))
            && Array.isArray(r.family) && r.family.length <= 12 && r.family.every(p => man(p) && Object.hasOwn(KIN, p.rel) && (p.wed === undefined || !!CountriesDB[p.wed]))
            && (r.heir === null || int(r.heir))
            && (r.plot === null || (obj(r.plot) && ['coup', 'poison', 'foreign'].includes(r.plot.kind) && pct(r.plot.power) && Array.isArray(r.plot.members) && r.plot.members.every(int) && (r.plot.from === null || !!CountriesDB[r.plot.from]) && (r.plot.lead === null || int(r.plot.lead))))
            && (r.feast === undefined || int(r.feast)) && Array.isArray(r.recent) && r.recent.every(k => typeof k === 'string') && Array.isArray(r.line) && r.line.every(p => face(p) && int(p.from) && int(p.to) && Object.hasOwn(Ruler.DEATHS, p.how)));
    }
}
Ruler.DEATHS = { illness: 'смерть от болезни', coup: 'гибель в ночь переворота', poison: 'смерть от яда', bullet: 'гибель от пули снайпера', exile: 'бегство за границу' };

if (typeof module !== 'undefined' && module.exports) module.exports = { Ruler, RULER, ORIGINS, POSTS, TEMPERS };
