// =====================================================================
// НАЦИОНАЛЬНЫЕ ПРОЕКТЫ И МИРНАЯ ПОБЕДА
//
// Большие программы на 8–14 ходов: плата каждый ход из бюджета, по
// завершении — эффект навсегда. Цена меряется недельным сбором налогов при
// ставке 10% и фиксируется при запуске, поэтому проект одинаково тяжёл для
// США и Грузии, а снизить налог ради скидки нельзя. Одновременно — не
// больше PARALLEL. Казна пуста — работы стоят и денег не просят.
//
// Три ветки — три пути к победе в партии «Мирный путь»:
//   дом        — «Процветание»: все внутренние реформы, развитые области,
//                довольные люди и ни копейки долга;
//   дипломатия — «Лидер мира»: проекты держат репутацию (отношения со всеми
//                тянутся к ней, а не к нулю); победа — когда большинство
//                стран дружелюбны несколько ходов подряд;
//   космос     — «Лунная база»: четыре этапа по очереди. База на Луне
//                одна: кто построил первым, тот и победил. ИИ тоже летит.
// =====================================================================
const GRAND = {
    education: { group: 'home', icon: '🎓', name: 'Реформа образования', weeks: 5, turns: 10, research: 4,
        text: 'Исследования идут на четверть быстрее.' },
    health: { group: 'home', icon: '🏥', name: 'Медицина для всех', weeks: 5, turns: 10, loyalty: 0.05, growth: 1.5,
        text: 'Население растёт в полтора раза быстрее, лояльность тянется на 5% выше.' },
    rail: { group: 'home', icon: '🚄', name: 'Скоростные дороги', weeks: 6, turns: 10, tax: 1.08,
        text: 'Налоги +8%.' },
    green: { group: 'home', icon: '🌱', name: 'Новая энергетика', weeks: 6, turns: 10, energy: 1.25,
        text: 'Производство энергии +25%.' },
    embassies: { group: 'world', icon: '🏛️', name: 'Сеть посольств', weeks: 4, turns: 8, standing: 10, influence: 1,
        text: 'Репутация +10, влияние +1 за ход.' },
    fund: { group: 'world', icon: '🤲', name: 'Фонд развития', weeks: 7, turns: 12, standing: 15,
        text: 'Помощь бедным странам: репутация +15.' },
    expo: { group: 'world', icon: '🎡', name: 'Всемирная выставка', weeks: 5, turns: 8, standing: 10, gain: 20,
        text: 'Репутация +10 и сразу 20 влияния.' },
    satellite: { group: 'space', icon: '🛰️', name: 'Первый спутник', weeks: 6, turns: 8, recon: true,
        text: 'Разведка на суше и на море всегда удаётся.' },
    orbit: { group: 'space', icon: '👩‍🚀', name: 'Человек на орбите', weeks: 9, turns: 10, needs: 'satellite', influence: 1, gain: 15,
        text: 'Влияние +1 за ход и сразу 15.' },
    flyby: { group: 'space', icon: '🚀', name: 'Облёт Луны', weeks: 11, turns: 10, needs: 'orbit', standing: 5, gain: 20,
        text: 'Репутация +5 и сразу 20 влияния.' },
    moonbase: { group: 'space', icon: '🌙', name: 'Лунная база', weeks: 18, turns: 14, needs: 'flyby', standing: 10, single: true,
        text: 'База одна на весь мир: репутация +10, а в «Мирном пути» — победа.' },
};

const GRAND_RULES = {
    PARALLEL: 2,
    FRIEND: 25,             // с таких отношений страна считается дружелюбной
    FRIENDS_SHARE: 0.6,     // «Лидер мира»: доля дружелюбных стран
    FRIENDS_TURNS: 5,       // и столько ходов подряд
    DEVELOPMENT: 14,        // «Процветание»: уровней развития на область (без портов)
    LOYALTY: 0.85,
    AI_CHANCE: 0.12,        // ИИ при деньгах берётся за проект с таким шансом за ход
    AI_SAVED: 0.35,         // если в казне уже есть такая доля его цены
    AI_SPACE_WEEK: 10e6,    // в космос летят ИИ с такой экономикой (сбор за неделю при 10%)
};

const GRAND_GROUPS = {
    home: { name: 'Дом', victory: 'Процветание' },
    world: { name: 'Дипломатия', victory: 'Лидер мира' },
    space: { name: 'Космос', victory: 'Лунная база' },
};

class Grand {
    static init(d) { d.grand = {}; }
    static peek(d, cc) { return (d.grand && d.grand[cc]) || null; }
    static of(d, cc) { return d.grand[cc] || (d.grand[cc] = { done: {}, now: [], friends: 0 }); }
    static has(d, cc, id) { const g = Grand.peek(d, cc); return !!g && id in g.done; }

    // Эффект завершённых проектов: множители перемножаются, прибавки складываются.
    static factor(d, cc, key) {
        const g = Grand.peek(d, cc);
        let k = 1;
        if (g) for (const id in g.done) if (GRAND[id][key]) k *= GRAND[id][key];
        return k;
    }

    static sum(d, cc, key) {
        const g = Grand.peek(d, cc);
        let n = 0;
        if (g) for (const id in g.done) n += GRAND[id][key] || 0;
        return n;
    }

    static standing(d, cc) { return Grand.sum(d, cc, 'standing'); }

    // --- цена и запуск -------------------------------------------------------
    static week(d, cc) {
        const c = d.countries[cc];
        return c && c.taxRate > 0 ? d.countryBalance(cc).tax / c.taxRate * 0.1 : 0;
    }

    static cost(d, cc, id, week = Grand.week(d, cc)) {
        return Math.max(1e6, Math.round(week * GRAND[id].weeks / 1e5) * 1e5);
    }

    // Кто уже построил то, что бывает одно на весь мир.
    static owner(d, id) { return Object.keys(d.grand || {}).find(cc => id in d.grand[cc].done) || null; }

    static check(d, cc, id) {
        const plan = GRAND[id], c = d.countries[cc], g = Grand.peek(d, cc);
        if (d.gameOver || !plan || !c || !c.alive) return { ok: false, reason: 'Нельзя' };
        if (g && id in g.done) return { ok: false, reason: 'Завершено' };
        if (g && g.now.some(p => p.id === id)) return { ok: false, reason: 'Уже идёт' };
        if (plan.single && Grand.owner(d, id)) return { ok: false, reason: `Уже построила ${d.countries[Grand.owner(d, id)].name}` };
        if (plan.needs && !(g && plan.needs in g.done)) return { ok: false, reason: `Сначала — «${GRAND[plan.needs].name}»` };
        if (g && g.now.length >= GRAND_RULES.PARALLEL) return { ok: false, reason: `Одновременно — не больше ${GRAND_RULES.PARALLEL}` };
        const cost = Grand.cost(d, cc, id), pay = Math.ceil(cost / plan.turns);
        if (c.money < pay) return { ok: false, reason: 'В казне нет денег даже на первый взнос' };
        return { ok: true, cost, pay };
    }

    static start(d, cc, id) {
        const check = Grand.check(d, cc, id);
        if (!check.ok) return check;
        Grand.of(d, cc).now.push({ id, left: GRAND[id].turns, pay: check.pay });
        return check;
    }

    // Остановить: вложенное пропадает.
    static stop(d, cc, id) {
        const g = Grand.peek(d, cc);
        const i = g ? g.now.findIndex(p => p.id === id) : -1;
        if (d.gameOver || i < 0) return { ok: false, reason: 'Проект не идёт' };
        g.now.splice(i, 1);
        return { ok: true };
    }

    // Взнос за ход. Пустая казна — работы стоят.
    static due(d, cc) {
        const g = Grand.peek(d, cc);
        if (!g || !g.now.length || d.countries[cc].money <= 0) return 0;
        return g.now.reduce((s, p) => s + p.pay, 0);
    }

    // --- ход ------------------------------------------------------------------
    // paid — взнос этого хода уже списан бюджетом (0 — работы стояли).
    static settle(d, cc, paid, events) {
        const g = Grand.peek(d, cc);
        if (!g) return;
        const c = d.countries[cc];
        if (paid > 0) {
            for (const p of g.now) p.left--;
            for (const p of g.now.filter(x => x.left <= 0)) Grand.finish(d, cc, p.id, events);
            g.now = g.now.filter(p => p.left > 0);
        } else if (g.now.length && d.isHuman(cc)) {
            events.push({ type: 'grand', for: cc, message: '🏗️ Казна пуста: национальные проекты стоят, пока не появятся деньги.' });
        }
        c.influence = Math.min(RULES.INFLUENCE_MAX, c.influence + Grand.sum(d, cc, 'influence'));
    }

    static finish(d, cc, id, events) {
        const plan = GRAND[id], c = d.countries[cc];
        if (plan.single && Grand.owner(d, id)) {
            if (d.isHuman(cc)) events.push({ type: 'grand', for: cc, message: `${plan.icon} «${plan.name}»: нас опередила ${d.countries[Grand.owner(d, id)].name}.` });
            return;
        }
        Grand.of(d, cc).done[id] = d.turn + 1;
        if (plan.gain) c.influence = Math.min(RULES.INFLUENCE_MAX, c.influence + plan.gain);
        if (plan.single) for (const [other, g] of Object.entries(d.grand)) {
            if (other === cc || !g.now.some(p => p.id === id)) continue;
            g.now = g.now.filter(p => p.id !== id);
            if (d.isHuman(other)) events.push({ type: 'grand', for: other, message: `${plan.icon} ${c.name} первой построила лунную базу. Наша программа закрыта.` });
        }
        for (const h of d.humans) {
            if (h === cc) events.push({ type: 'grand', for: h, message: `${plan.icon} Национальный проект завершён: ${plan.name}. ${plan.text}` });
            else if (plan.group === 'space') events.push({ type: 'grand', for: h, message: `${plan.icon} Космическая гонка: ${c.name} — «${plan.name}».` });
        }
    }

    // --- пути к победе ----------------------------------------------------------
    static friends(d, cc) {
        const others = Object.values(d.countries).filter(c => c.alive && c.playable && c.id !== cc);
        const n = others.filter(c => Diplomacy.relation(d, cc, c.id) >= GRAND_RULES.FRIEND).length;
        return { n, all: others.length, need: Math.ceil(others.length * GRAND_RULES.FRIENDS_SHARE) };
    }

    static development(d, cc) {
        const regions = d.getCountryRegions(cc);
        if (!regions.length) return 0;
        const level = r => (r.development.industry || 0) + (r.development.agro || 0) + (r.development.oil || 0) + (r.development.infra || 0);
        return regions.reduce((s, r) => s + level(r), 0) / regions.length;
    }

    // Условия каждого пути: [текст, выполнено, доля 0…1].
    static paths(d, cc) {
        const regions = d.getCountryRegions(cc);
        const g = Grand.peek(d, cc) || { done: {}, now: [], friends: 0 };
        const doneOf = group => Object.keys(GRAND).filter(id => GRAND[id].group === group).map(id => [id in g.done, id]);
        const count = list => list.filter(([ok]) => ok).length;
        const home = doneOf('home'), space = doneOf('space');
        const dev = Grand.development(d, cc);
        const loyal = regions.length ? regions.reduce((s, r) => s + r.loyalty, 0) / regions.length : 0;
        const c = d.countries[cc], credit = Credit.peek(d, cc);
        const debt = (c.debt || 0) + Credit.bondsOwed(d, cc) + ((credit && credit.imf && credit.imf.left) || 0);
        const f = Grand.friends(d, cc);
        const aggressor = Credit.isAggressor(d, cc);
        const row = (text, share) => ({ text, share: Math.max(0, Math.min(1, share)), ok: share >= 1 });
        const first = Grand.owner(d, 'moonbase');
        return {
            home: [
                row(`Внутренние проекты: ${count(home)} из ${home.length}`, count(home) / home.length),
                row(`Развитие областей: ${dev.toFixed(1)} из ${GRAND_RULES.DEVELOPMENT} уровней в среднем`, dev / GRAND_RULES.DEVELOPMENT),
                row(`Лояльность: ${Math.round(loyal * 100)}% из ${Math.round(GRAND_RULES.LOYALTY * 100)}%`, loyal / GRAND_RULES.LOYALTY),
                row(debt ? 'Есть долги — их нужно погасить' : 'Долгов нет', debt ? 0 : 1),
            ],
            world: [
                row(`Дружелюбных стран: ${f.n} из ${f.need} (отношения от +${GRAND_RULES.FRIEND})`, f.n / Math.max(1, f.need)),
                row(`Ходов подряд: ${Math.min(g.friends, GRAND_RULES.FRIENDS_TURNS)} из ${GRAND_RULES.FRIENDS_TURNS}`, g.friends / GRAND_RULES.FRIENDS_TURNS),
                row(aggressor ? 'Идёт война, которую начали вы' : 'Захватнических войн нет', aggressor ? 0 : 1),
            ],
            space: [
                row(first && first !== cc ? `Лунную базу уже построила ${d.countries[first].name}` : `Космическая программа: ${count(space)} из ${space.length}`,
                    first && first !== cc ? 0 : count(space) / space.length),
            ],
        };
    }

    // Каким путём страна уже победила (или null). Вызывается раз в ход.
    static achieved(d, cc) {
        const g = Grand.peek(d, cc);
        if (!g) return null;
        const f = Grand.friends(d, cc);
        g.friends = f.n >= f.need && !Credit.isAggressor(d, cc) ? g.friends + 1 : 0;
        const paths = Grand.paths(d, cc);
        return Object.keys(paths).find(key => paths[key].every(x => x.ok)) || null;
    }

    // --- ИИ -----------------------------------------------------------------------
    // Мирные страны при деньгах берутся за проекты: сперва дом и космос по
    // очереди, экспансионистам дипломатия ни к чему.
    static planAI(d, country) {
        const g = Grand.peek(d, country.id);
        if ((g && g.now.length) || Math.random() >= GRAND_RULES.AI_CHANCE) return;
        const order = World.traitId(d, country.id) === 'expansionist'
            ? ['rail', 'green', 'satellite', 'orbit', 'flyby', 'moonbase', 'education', 'health']
            : ['rail', 'education', 'satellite', 'embassies', 'green', 'orbit', 'health', 'flyby', 'fund', 'moonbase', 'expo'];
        const week = Grand.week(d, country.id);
        const id = order.find(x => (GRAND[x].group !== 'space' || week >= GRAND_RULES.AI_SPACE_WEEK) && Grand.check(d, country.id, x).ok);
        if (id && country.money >= Grand.cost(d, country.id, id, week) * GRAND_RULES.AI_SAVED) Grand.start(d, country.id, id);
    }

    // --- сохранение ------------------------------------------------------------
    static serialize(d) { return structuredClone(d.grand || {}); }

    static valid(x) {
        const obj = o => !!o && typeof o === 'object' && !Array.isArray(o);
        const int = n => Number.isSafeInteger(n) && n >= 0;
        return obj(x) && Object.entries(x).every(([cc, g]) => CountriesDB[cc] && obj(g) && obj(g.done) && Array.isArray(g.now) && int(g.friends)
            && Object.entries(g.done).every(([id, t]) => GRAND[id] && int(t))
            && g.now.every(p => obj(p) && GRAND[p.id] && int(p.left) && p.left > 0 && int(p.pay)));
    }

    static restore(d, x) { d.grand = structuredClone(x); }
}

if (typeof module !== 'undefined' && module.exports) module.exports = { Grand, GRAND, GRAND_RULES, GRAND_GROUPS };
