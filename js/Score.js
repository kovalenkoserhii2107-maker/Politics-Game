// =====================================================================
// ЦЕЛЬ ПАРТИИ И СЧЁТ
//
// Счёт державы — земли, люди, экономика, наука и армия. Большие величины
// сжаты корнем, чтобы Китай не выигрывал у Молдовы одним размером. В
// партиях «на время» побеждает тот, чей счёт больше всех вырос с начала:
// так маленькая страна на равных спорит с большой.
// =====================================================================
const GOALS = {
    domination: { name: 'Мировое господство', short: 'Господство', text: 'Победа — все области суверенных стран под одним флагом.' },
    turns30: { name: 'Партия на 30 ходов', short: '30 ходов', turns: 30, text: 'Через 30 ходов побеждает тот, чья держава выросла сильнее всех: земли, люди, экономика, наука, армия.' },
    turns60: { name: 'Партия на 60 ходов', short: '60 ходов', turns: 60, text: 'Через 60 ходов побеждает тот, чья держава выросла сильнее всех.' },
    peace: { name: 'Мирный путь', short: 'Мирный путь', peace: true, text: 'Победа — первым пройти один из трёх путей: процветание дома, дружба большинства стран или база на Луне. Захват мира тоже считается.' },
    coop: { name: 'Вместе против мира', short: 'Вместе', share: 0.2, multiplayer: true, text: 'Все игроки — одна команда. Победа, когда вместе держите пятую часть областей мира.' },
};

const SCORE_CHRONICLE_MAX = 300;   // сколько ходов помнит хроника

const SCORE_PARTS = {
    land: { name: 'Земли', icon: '🚩' },
    people: { name: 'Люди', icon: '👥' },
    economy: { name: 'Экономика', icon: '💰' },
    science: { name: 'Наука', icon: '🔬' },
    army: { name: 'Армия', icon: '🪖' },
};

class Score {
    static parts(d, cc) {
        const c = d.countries[cc];
        const regions = d.regionsByCountry[cc] ? d.regionsByCountry[cc].length : 0;
        if (!c || !c.alive || !regions) return { land: 0, people: 0, economy: 0, science: 0, army: 0 };
        let pop = 0;
        for (const region of d.getCountryRegions(cc)) pop += region.population;
        const tax = Math.max(0, d.countryBalance(cc).tax) / 1e6;
        let steps = 0;
        for (const unitId of Object.keys(UnitsDB)) steps += (c.tech[unitId] || 1) - 1;
        return {
            land: regions * 10,
            people: Math.round(Math.sqrt(pop / 1e6) * 6),
            economy: Math.round(Math.sqrt(tax) * 12 + Math.sqrt(Math.max(0, c.money) / 1e6) * 2),
            science: (c.techs || []).length * 10 + steps,
            army: Math.round(Math.sqrt(Math.max(0, d.calculateMilitaryPower(cc))) * 2),
        };
    }

    static total(d, cc) {
        const p = Score.parts(d, cc);
        return p.land + p.people + p.economy + p.science + p.army;
    }

    // Отметка счёта в начале партии — от неё считается рост.
    static init(d) {
        d.scoreStart = {};
        for (const cc of Object.keys(d.countries)) {
            if (d.countries[cc].playable && d.regionsByCountry[cc].length) d.scoreStart[cc] = Score.total(d, cc);
        }
    }

    static gain(d, cc) {
        const start = d.scoreStart && d.scoreStart[cc];
        return Score.total(d, cc) - (Number.isFinite(start) ? start : 0);
    }

    // Таблица: люди всегда, из остальных — самые растущие. Счёт считаем не
    // для всех двухсот стран: сначала отбираем крупных по числу областей.
    static ranking(d, limit = 8) {
        const humans = d.humans.filter(cc => d.countries[cc]);
        const others = Object.keys(d.scoreStart || {})
            .filter(cc => !d.isHuman(cc) && d.countries[cc].alive)
            .sort((a, b) => d.regionsByCountry[b].length - d.regionsByCountry[a].length)
            .slice(0, 30);
        const rows = [...humans, ...others].map(cc => ({ cc, total: Score.total(d, cc), gain: Score.gain(d, cc), human: d.isHuman(cc) }));
        rows.sort((a, b) => b.gain - a.gain || b.total - a.total);
        const shown = rows.filter((r, i) => r.human || i < limit);
        return shown.map(r => ({ ...r, place: rows.indexOf(r) + 1 }));
    }

    // Доля областей суверенных стран у людей — для совместной цели.
    static humanShare(d) {
        let total = 0, held = 0;
        for (const region of Object.values(d.regions)) {
            if (!CountriesDB[region.originalOwner].playable) continue;
            total++;
            if (d.isHuman(region.owner)) held++;
        }
        return total ? held / total : 0;
    }

    // Конец партии по цели. Вызывается после смены хода.
    static checkEnd(d, events) {
        if (d.gameOver) return;
        const goal = GOALS[d.goal] || GOALS.domination;
        const alive = d.humans.filter(cc => d.countries[cc].alive);
        if (goal.share) {
            if (Score.humanShare(d) >= goal.share) {
                d.gameOver = true;
                d.outcome = 'victory';
                d.winner = 'team';
                events.push({ message: `🏆 Вместе вы держите ${Math.round(goal.share * 100)}% областей мира. Общая победа!` });
            }
            return;
        }
        if (goal.peace) {
            for (const cc of alive) {
                const path = Grand.achieved(d, cc);
                if (!path || d.gameOver) continue;
                d.gameOver = true;
                d.outcome = 'victory';
                d.winner = cc;
                d.wonBy = path;
                events.push({ message: `🕊️ Мирная победа: ${d.countries[cc].name} — «${GRAND_GROUPS[path].victory}».` });
            }
            return;
        }
        if (!goal.turns || d.turn < goal.turns || !alive.length) return;
        // в сетевой игре соревнуются люди, в одиночной — со всем миром
        const pool = d.multiplayer ? alive : Object.keys(d.scoreStart || {}).filter(cc => d.countries[cc].alive);
        let best = null, bestGain = -Infinity;
        for (const cc of pool) {
            const g = Score.gain(d, cc);
            if (g > bestGain) { best = cc; bestGain = g; }
        }
        d.gameOver = true;
        d.winner = best;
        d.outcome = d.isHuman(best) ? 'victory' : 'defeat';
        events.push({ message: `🏁 Партия окончена. Больше всех выросла ${d.countries[best].name}: +${bestGain} очков.` });
    }

    // Итог глазами игрока cc — для экрана конца партии.
    static verdict(d, cc) {
        const goal = GOALS[d.goal] || GOALS.domination;
        const name = d.countries[cc].name;
        if (d.winner === 'team') return { victory: true, title: 'Общая победа', text: `Вместе вы удержали ${Math.round(goal.share * 100)}% областей мира на ${d.turn}-м ходу.` };
        if (goal.turns && d.winner) {
            const signed = n => `${n >= 0 ? '+' : '−'}${Math.abs(n)}`;
            // в сетевой игре место — среди игроков, в одиночной — в мире
            const rows = (d.multiplayer ? d.humans : Score.ranking(d, 3).map(r => r.cc))
                .map(x => ({ cc: x, gain: Score.gain(d, x) })).sort((a, b) => b.gain - a.gain);
            const index = rows.findIndex(r => r.cc === cc);
            const place = d.multiplayer ? index + 1 : (Score.ranking(d, 3).find(r => r.cc === cc) || {}).place;
            const gain = Score.gain(d, cc);
            const victory = d.winner === cc;
            const winner = d.countries[d.winner].name;
            const where = d.multiplayer ? `${place}-е место из ${rows.length}` : `${place}-е место в мире`;
            return {
                victory,
                title: victory ? 'Победа!' : 'Партия окончена',
                text: victory
                    ? `${name} выросла сильнее всех за ${goal.turns} ходов: ${signed(gain)} очков.`
                    : `Победила ${winner}. ${name}: ${d.countries[cc].alive ? `${where}, ${signed(gain)} очков` : 'выбыла'}.`,
            };
        }
        if (goal.peace && d.winner && d.wonBy) {
            const path = GRAND_GROUPS[d.wonBy].victory;
            return d.winner === cc
                ? { victory: true, title: `Победа: ${path}`, text: `${name} победила мирным путём на ${d.turn}-м ходу.` }
                : { victory: false, title: 'Партия окончена', text: `${d.countries[d.winner].name} первой прошла мирный путь «${path}» на ${d.turn}-м ходу.` };
        }
        if (d.winner && d.winner !== cc) return { victory: false, title: 'Мировое господство', text: `${d.countries[d.winner].name} объединила мир под своим флагом на ${d.turn}-м ходу.` };
        if (d.winner === cc || (d.outcome === 'victory' && !d.winner)) {
            return { victory: true, title: 'Мировое господство', text: `${name}: все ${d.campaignProgress(cc).total} областей суверенных стран под вашим управлением. Победа на ${d.turn}-м ходу${d.cheatMode ? ' в режиме бога' : ''}.` };
        }
        return { victory: false, title: 'Кампания завершена', text: `${name} потеряла все области на ${d.turn}-м ходу. Попробуйте другой экономический курс или другую страну.` };
    }

    // --- хроника партии: показатели по ходам для графиков ------------------
    // Люди и три самых сильных соседа — с ними и сравнивать; соседей мало —
    // добираем сильнейшими в мире.
    static initChronicle(d) {
        const pool = Object.keys(d.scoreStart || {}).filter(cc => !d.isHuman(cc))
            .sort((a, b) => d.scoreStart[b] - d.scoreStart[a]);
        const near = new Set();
        for (const cc of d.humans) {
            for (const region of d.getCountryRegions(cc)) {
                for (const id of d.getNeighbors(region.id)) if (d.regions[id]) near.add(d.regions[id].owner);
            }
        }
        const ai = [...pool.filter(cc => near.has(cc)), ...pool.filter(cc => !near.has(cc))].slice(0, 3);
        d.chronicle = { countries: [...d.humans, ...ai], turns: [] };
        Score.record(d);
    }

    // Игрок перешёл к стране, которой нет на графиках: до этого хода по ней нули.
    static follow(d, cc) {
        const ch = d.chronicle;
        if (!ch || ch.countries.includes(cc)) return;
        ch.countries.push(cc);
        for (const t of ch.turns) t[1].push([0, 0, 0, 0]);
        Score.record(d);
    }

    static record(d) {
        if (!d.chronicle) return;
        const row = d.chronicle.countries.map(cc => {
            const c = d.countries[cc];
            const alive = c.alive && d.regionsByCountry[cc].length;
            return alive ? [d.regionsByCountry[cc].length, Math.round(c.money / 1e5) / 10, Math.round(d.calculateMilitaryPower(cc)), Score.total(d, cc)] : [0, 0, 0, 0];
        });
        d.chronicle.turns = d.chronicle.turns.filter(t => t[0] !== d.turn);
        d.chronicle.turns.push([d.turn, row]);
        if (d.chronicle.turns.length > SCORE_CHRONICLE_MAX) d.chronicle.turns.shift();
    }

    static validChronicle(c) {
        if (!c || !Array.isArray(c.countries) || !c.countries.every(cc => CountriesDB[cc]) || !Array.isArray(c.turns)) return false;
        return c.turns.every(t => Array.isArray(t) && Number.isInteger(t[0]) && Array.isArray(t[1]) && t[1].length === c.countries.length
            && t[1].every(v => Array.isArray(v) && v.length === 4 && v.every(Number.isFinite)));
    }

    static valid(start) {
        return !!start && typeof start === 'object'
            && Object.entries(start).every(([cc, v]) => CountriesDB[cc] && Number.isFinite(v));
    }
}

if (typeof module !== 'undefined' && module.exports) module.exports = { Score, GOALS, SCORE_PARTS };
