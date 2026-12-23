// =====================================================================
// ГЕНЕРАЛЫ
//
// До GENERALS.MAX на страну. Генерал стоит в своей области и усиливает
// войска, которые из неё наступают или её обороняют; бонус считается по
// доле войск, идущих под его началом. За выигранные бои растёт опыт, с ним
// ранг (до 3-го) и бонус. Взяли область его войсками — он переходит в неё.
// Область потеряна: есть куда отойти — отходит, окружён — попадает в плен.
// Имена — позывные: страны в игре любые.
// =====================================================================
const GENERALS = {
    MAX: 3,
    INFLUENCE: 15,
    WEEKS: 0.5,                 // цена — доля недельного сбора налогов (Grand.week)
    MIN: 5e5,
    RANK_XP: [0, 2, 5],         // побед до ранга
    RANK_FACTOR: [1, 1.5, 2],
    AI_MAX: 1,
};

const GENERAL_TRAITS = {
    assault:   { name: 'Штурмовик', icon: '⚔️', attack: 0.12, text: 'удар' },
    defender:  { name: 'Мастер обороны', icon: '🛡️', defense: 0.12, text: 'оборона' },
    tactician: { name: 'Тактик', icon: '🧠', losses: 0.15, text: 'потери' },
    quarter:   { name: 'Снабженец', icon: '📦', upkeep: 0.2, text: 'содержание' },
};

const GENERAL_NAMES = ['Сокол', 'Гранит', 'Вихрь', 'Барс', 'Кремень', 'Шторм', 'Север', 'Ястреб', 'Титан', 'Рубин', 'Компас', 'Гром', 'Лис', 'Маяк', 'Клинок', 'Орион'];

class Generals {
    static init(d) { d.generals = {}; }
    static list(d, cc) { return (d.generals && d.generals[cc]) || []; }
    static rank(g) { return GENERALS.RANK_XP.filter(x => g.xp >= x).length; }

    static find(d, cc, id) { return Generals.list(d, cc).find(g => g.id === id) || null; }
    static at(d, cc, regionId) { return Generals.list(d, cc).filter(g => g.region === regionId); }

    // Бонус key генералов страны в области (0 — нет).
    static bonus(d, cc, regionId, key) {
        let sum = 0;
        for (const g of Generals.list(d, cc)) {
            if (g.region === regionId && GENERAL_TRAITS[g.trait][key]) sum += GENERAL_TRAITS[g.trait][key] * GENERALS.RANK_FACTOR[Generals.rank(g) - 1];
        }
        return sum;
    }

    // Бонус удара с нескольких областей — по доле войск под командой генерала.
    static share(d, cc, sources, key) {
        const size = f => Object.values(f || {}).reduce((s, n) => s + (n || 0), 0);
        const all = sources.reduce((s, x) => s + size(x.forces), 0);
        if (!all) return 0;
        return sources.reduce((s, x) => s + Generals.bonus(d, cc, x.from, key) * size(x.forces) / all, 0);
    }

    static cost(d, cc) { return Math.max(GENERALS.MIN, Math.round(Grand.week(d, cc) * GENERALS.WEEKS / 1e5) * 1e5); }

    static hire(d, cc, trait, regionId) {
        const c = d.countries[cc], region = d.regions[regionId];
        if (d.gameOver || !c || !c.alive || !Object.hasOwn(GENERAL_TRAITS, trait) || !region || region.owner !== cc) return { ok: false, reason: 'Нельзя' };
        const list = Generals.list(d, cc);
        if (list.length >= GENERALS.MAX) return { ok: false, reason: `Больше ${GENERALS.MAX} генералов держать нельзя` };
        const cost = Generals.cost(d, cc);
        if (c.influence < GENERALS.INFLUENCE) return { ok: false, reason: `Нужно ${GENERALS.INFLUENCE} влияния` };
        if (c.money < cost) return { ok: false, reason: 'Недостаточно средств' };
        c.influence -= GENERALS.INFLUENCE;
        c.money -= cost;
        const id = list.reduce((m, g) => Math.max(m, g.id), 0) + 1;
        const free = GENERAL_NAMES.filter(n => !list.some(g => g.name === n));
        const general = { id, name: free[Math.floor(Math.random() * free.length)], trait, region: regionId, xp: 0, moved: -1 };
        (d.generals[cc] || (d.generals[cc] = [])).push(general);
        return { ok: true, general, cost };
    }

    // Перевести в другую свою область — раз в ход.
    static assign(d, cc, id, regionId) {
        const g = Generals.find(d, cc, id), region = d.regions[regionId];
        if (d.gameOver || !g || !region || region.owner !== cc) return { ok: false, reason: 'Нельзя' };
        if (g.region === regionId) return { ok: false, reason: 'Он уже здесь' };
        if (g.moved === d.turn) return { ok: false, reason: 'Генерал уже переезжал в этот ход' };
        g.region = regionId;
        g.moved = d.turn;
        return { ok: true };
    }

    static dismiss(d, cc, id) {
        const g = Generals.find(d, cc, id);
        if (d.gameOver || !g) return { ok: false, reason: 'Нельзя' };
        d.generals[cc] = d.generals[cc].filter(x => x !== g);
        return { ok: true };
    }

    static describe(g) {
        const t = GENERAL_TRAITS[g.trait], rank = Generals.rank(g);
        const value = Math.round((t.attack || t.defense || t.losses || t.upkeep) * GENERALS.RANK_FACTOR[rank - 1] * 100);
        return `${t.text} ${t.losses || t.upkeep ? '−' : '+'}${value}%`;
    }

    // --- бой --------------------------------------------------------------------
    // sources: [{ from, country, forces }]; retreat — куда отошли защитники.
    static afterBattle(d, { target, defender, attacker, won, sources, retreat }) {
        const notes = [];
        const promote = (cc, g) => {
            const before = Generals.rank(g);
            g.xp++;
            if (Generals.rank(g) > before) notes.push(`Генерал «${g.name}» получил ${Generals.rank(g)}-й ранг.`);
        };
        if (won) {
            for (const s of sources) for (const g of Generals.at(d, s.country, s.from)) {
                promote(s.country, g);
                if (s.country === attacker) g.region = target;
            }
            for (const g of Generals.at(d, defender, target)) {
                if (retreat) { g.region = retreat; continue; }
                d.generals[defender] = d.generals[defender].filter(x => x !== g);
                notes.push(`Генерал «${g.name}» попал в плен.`);
            }
        } else for (const g of Generals.at(d, defender, target)) promote(defender, g);
        return notes;
    }

    // Область ушла без боя (раздел, отделение) — генерал едет в столицу.
    static endTurn(d) {
        for (const cc of Object.keys(d.generals)) {
            const c = d.countries[cc], own = d.getCountryRegions(cc);
            if (!c.alive || !own.length) { delete d.generals[cc]; continue; }
            const home = c.capital && d.regions[c.capital].owner === cc ? c.capital : own[0].id;
            for (const g of d.generals[cc]) if (!d.regions[g.region] || d.regions[g.region].owner !== cc) g.region = home;
        }
    }

    // ИИ на войне держит одного — у самой сильной области фронта.
    static planAI(d, country, front) {
        const cc = country.id;
        const post = front.reduce((a, b) => (d.armyPower(b.army, cc) > d.armyPower(a.army, cc) ? b : a));
        const list = Generals.list(d, cc);
        if (list.length < GENERALS.AI_MAX) {
            if (country.influence >= GENERALS.INFLUENCE + 20 && country.money > Generals.cost(d, cc) * 6 && Math.random() < 0.3) Generals.hire(d, cc, Math.random() < 0.6 ? 'assault' : 'defender', post.id);
        } else if (d.turn % 3 === 0) for (const g of list) Generals.assign(d, cc, g.id, post.id);
    }

    static serialize(d) { return structuredClone(d.generals || {}); }
    static valid(x) {
        const obj = o => !!o && typeof o === 'object' && !Array.isArray(o);
        return obj(x) && Object.entries(x).every(([cc, list]) => CountriesDB[cc] && Array.isArray(list) && list.length <= GENERALS.MAX && list.every(g => obj(g)
            && Number.isInteger(g.id) && typeof g.name === 'string' && g.name.length <= 20 && Object.hasOwn(GENERAL_TRAITS, g.trait) && RegionsDB[g.region]
            && Number.isInteger(g.xp) && g.xp >= 0 && Number.isInteger(g.moved)));
    }
    static restore(d, x) { d.generals = structuredClone(x); }
}

if (typeof module !== 'undefined' && module.exports) module.exports = { Generals, GENERALS, GENERAL_TRAITS };
