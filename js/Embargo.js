// =====================================================================
// ТОРГОВОЕ ЭМБАРГО
//
// Страна отказывается торговать с другой. Удар по торговле цели — доля
// мировой экономики, что закрылась для неё (ВВП × население), но не больше
// EMBARGO.MAX; сам запретивший теряет долю поменьше. Поэтому эмбарго
// Грузии почти незаметно, а США или сразу нескольких крупных стран —
// больно. Союзники, которым цель тоже не мила, присоединяются.
// Отношения падают сразу и держатся низкими, торговый договор рвётся.
// =====================================================================
const EMBARGO = {
    INFLUENCE: 8, RELATION: -20, DRIFT: -25, MAX: 0.4, SELF: 0.5,
    AI_CHANCE: 0.05, AI_RELATION: -50, AI_LIFT: -25, AI_WEIGHT: 0.01,
};

class Embargo {
    static init(d) { d.embargo = {}; }

    // Доля страны в мировой экономике.
    static weight(cc) {
        if (!Embargo.weights) {
            const value = c => (c.playable && c.gdp > 0 ? c.gdp * c.population : 0);
            const all = Object.values(CountriesDB).reduce((s, c) => s + value(c), 0) || 1;
            Embargo.weights = Object.fromEntries(Object.entries(CountriesDB).map(([id, c]) => [id, value(c) / all]));
        }
        return Embargo.weights[cc] || 0;
    }

    static key(by, target) { return `${by}>${target}`; }
    static has(d, by, target) { return Embargo.key(by, target) in d.embargo; }
    static against(d, cc) { return Object.keys(d.embargo).filter(k => k.endsWith('>' + cc)).map(k => k.split('>')[0]); }
    static by(d, cc) { return Object.keys(d.embargo).filter(k => k.startsWith(cc + '>')).map(k => k.split('>')[1]); }

    // Какая доля торговли страны остаётся.
    static reach(d, cc) {
        let lost = 0, own = 0;
        for (const k in d.embargo) {
            if (k.endsWith('>' + cc)) lost += Embargo.weight(k.slice(0, k.indexOf('>')));
            else if (k.startsWith(cc + '>')) own += Embargo.weight(k.slice(k.indexOf('>') + 1)) * EMBARGO.SELF;
        }
        return 1 - Math.min(EMBARGO.MAX, lost + own);
    }

    static impose(d, by, target) {
        const c = d.countries[by], t = d.countries[target];
        if (d.gameOver || !c || !t || by === target || !c.alive || !t.alive || !t.playable) return { ok: false, reason: 'Нельзя' };
        if (Embargo.has(d, by, target)) return { ok: false, reason: 'Эмбарго уже действует' };
        if (Diplomacy.isAllied(d, by, target)) return { ok: false, reason: 'Сначала выйдите из союза' };
        if (c.influence < EMBARGO.INFLUENCE) return { ok: false, reason: `Нужно ${EMBARGO.INFLUENCE} влияния` };
        c.influence -= EMBARGO.INFLUENCE;
        const joined = [by];
        for (const ally of Diplomacy.allies(d, by)) {
            if (ally !== target && !d.isHuman(ally) && !Embargo.has(d, ally, target) && !Diplomacy.isAllied(d, ally, target) && Diplomacy.relation(d, ally, target) <= 0) joined.push(ally);
        }
        for (const cc of joined) {
            d.embargo[Embargo.key(cc, target)] = d.turn;
            delete d.deals[d.pairKey(cc, target)];
            Diplomacy.changeRelation(d, cc, target, EMBARGO.RELATION);
        }
        if (d.isHuman(target)) d.diploEvents.push({ type: 'embargo', for: target, message: `🚫 ${joined.map(x => d.countries[x].name).join(', ')}: торговое эмбарго против вас. Торговля упала до ${Math.round(Embargo.reach(d, target) * 100)}%.` });
        return { ok: true, joined: joined.slice(1) };
    }

    static lift(d, by, target) {
        if (d.gameOver || !Embargo.has(d, by, target)) return { ok: false, reason: 'Эмбарго нет' };
        delete d.embargo[Embargo.key(by, target)];
        Diplomacy.changeRelation(d, by, target, 10);
        if (d.isHuman(target)) d.diploEvents.push({ type: 'embargo', for: target, message: `✅ ${d.countries[by].name} снимает торговое эмбарго.` });
        return { ok: true };
    }

    // Крупные экономики вводят эмбарго против врагов и тех, кого терпеть
    // не могут; потеплели отношения — снимают.
    static planAI(d) {
        for (const k of Object.keys(d.embargo)) {
            const [by, target] = k.split('>');
            if (!d.countries[by].alive || !d.countries[target].alive) { delete d.embargo[k]; continue; }
            if (!d.isHuman(by) && !d.isAtWar(by, target) && Diplomacy.relation(d, by, target) > EMBARGO.AI_LIFT) Embargo.lift(d, by, target);
        }
        for (const key in d.relations) {
            if (d.relations[key] > EMBARGO.AI_RELATION || Math.random() >= EMBARGO.AI_CHANCE) continue;
            const [a, b] = key.split('|');
            const [by, target] = Embargo.weight(a) >= Embargo.weight(b) ? [a, b] : [b, a];
            if (!d.isHuman(by) && Embargo.weight(by) >= EMBARGO.AI_WEIGHT) Embargo.impose(d, by, target);
        }
    }

    static serialize(d) { return { ...d.embargo }; }
    static valid(x) {
        return !!x && typeof x === 'object' && !Array.isArray(x) && Object.entries(x).every(([k, t]) => {
            const pair = k.split('>');
            return pair.length === 2 && pair.every(cc => CountriesDB[cc]) && Number.isInteger(t);
        });
    }
    static restore(d, x) { d.embargo = { ...x }; }
}

if (typeof module !== 'undefined' && module.exports) module.exports = { Embargo, EMBARGO };
