// =====================================================================
// СПЕЦОПЕРАЦИИ
//
// Тайные дела в чужой области: до OPS_RULES.PER_TURN за ход, по одной на
// область. Деньги и влияние платим сразу, итог — после хода. Удалось —
// виновных не нашли. Провал: агентов ловят, отношения падают, влияние
// тоже. Спутник (национальный проект) повышает шанс.
// =====================================================================
const OPS = {
    sabotage: { icon: '💣', name: 'Диверсия', weeks: 0.3, base: 0.6, text: 'Ломает один уровень самой развитой отрасли области.' },
    protest:  { icon: '📢', name: 'Поддержать протесты', weeks: 0.4, base: 0.45, text: 'Недовольство +40%, лояльность −15%: может вспыхнуть восстание.' },
    steal:    { icon: '💾', name: 'Кража технологии', weeks: 0.6, base: 0.4, text: 'Если там есть технология, которую вы сейчас изучаете, — минус 3 хода.' },
    bribe:    { icon: '💼', name: 'Подкуп гарнизона', weeks: 0.7, base: 0.4, war: true, text: 'Пятая часть войск области разойдётся по домам. Только на войне.' },
};

const OPS_RULES = {
    PER_TURN: 2, INFLUENCE: 5, MIN: 3e5, SATELLITE: 0.15,
    CAUGHT_RELATION: -20, CAUGHT_INFLUENCE: 5, STEAL_TURNS: 3, BRIBE: 0.2,
    AI_WAR_CHANCE: 0.12, AI_HOSTILE_CHANCE: 0.01, AI_HOSTILE: -60,
};

class Ops {
    static init(d) { d.ops = []; }

    static cost(d, cc, kind) { return Math.max(OPS_RULES.MIN, Math.round(Grand.week(d, cc) * OPS[kind].weeks / 1e5) * 1e5); }

    static chance(d, cc, regionId, kind) {
        const region = d.regions[regionId];
        let p = OPS[kind].base + (Grand.has(d, cc, 'satellite') ? OPS_RULES.SATELLITE : 0);
        if (kind === 'protest') p += (1 - region.loyalty) * 0.4;
        if (d.countries[region.owner].capital === regionId) p -= 0.1;
        return Math.round(Math.min(0.9, Math.max(0.1, p)) * 100);
    }

    static target(region) {
        const levels = Object.keys(DEVELOPMENT).filter(k => (region.development[k] || 0) > 0);
        return levels.length ? levels.reduce((a, b) => (region.development[b] > region.development[a] ? b : a)) : null;
    }

    static check(d, cc, regionId, kind) {
        const region = d.regions[regionId], c = d.countries[cc];
        if (d.gameOver || !Object.hasOwn(OPS, kind) || !region || !c || !c.alive || region.owner === cc || !d.countries[region.owner].playable) return { ok: false, reason: 'Нельзя' };
        if (d.cheatMode && region.owner === d.playerCountry && cc !== d.playerCountry) return { ok: false, reason: 'Режим бога защищает территории игрока' };
        if (Diplomacy.isAllied(d, cc, region.owner)) return { ok: false, reason: 'Это союзник' };
        if (OPS[kind].war && !d.isAtWar(cc, region.owner)) return { ok: false, reason: 'Только на войне' };
        const mine = d.ops.filter(o => o.cc === cc);
        if (mine.some(o => o.region === regionId)) return { ok: false, reason: 'Здесь уже готовится операция' };
        if (mine.length >= OPS_RULES.PER_TURN) return { ok: false, reason: `Не больше ${OPS_RULES.PER_TURN} операций за ход` };
        if (kind === 'sabotage' && !Ops.target(region)) return { ok: false, reason: 'Ломать нечего: область не развита' };
        if (kind === 'steal') {
            if (!c.research) return { ok: false, reason: 'Сначала начните исследование в «Науке»' };
            if (!Tech.has(d.countries[region.owner], c.research.id)) return { ok: false, reason: `У них нет технологии «${TECH_TREE[c.research.id].name}»` };
        }
        const cost = Ops.cost(d, cc, kind);
        if (c.influence < OPS_RULES.INFLUENCE) return { ok: false, reason: `Нужно ${OPS_RULES.INFLUENCE} влияния` };
        if (c.money < cost) return { ok: false, reason: 'Недостаточно средств' };
        return { ok: true, cost };
    }

    static queue(d, cc, regionId, kind) {
        const check = Ops.check(d, cc, regionId, kind);
        if (!check.ok) return check;
        const c = d.countries[cc];
        c.money -= check.cost;
        c.influence -= OPS_RULES.INFLUENCE;
        d.ops.push({ cc, region: regionId, kind, cost: check.cost, prob: Ops.chance(d, cc, regionId, kind) });
        return check;
    }

    static cancel(d, cc, regionId) {
        const i = d.ops.findIndex(o => o.cc === cc && o.region === regionId);
        if (d.gameOver || i < 0) return { ok: false, reason: 'Нечего отменять' };
        const [o] = d.ops.splice(i, 1);
        d.countries[cc].money += o.cost;
        d.countries[cc].influence = Math.min(RULES.INFLUENCE_MAX, d.countries[cc].influence + OPS_RULES.INFLUENCE);
        return { ok: true };
    }

    // До боёв: подкуп ослабляет гарнизон уже в этом ходу.
    static resolve(d, logs) {
        for (const o of d.ops) {
            const region = d.regions[o.region], op = OPS[o.kind], victim = region.owner;
            if (victim === o.cc || !d.countries[o.cc].alive) continue;
            const say = (cc, success, message) => { if (d.isHuman(cc)) logs.push({ for: cc, success, message, region: o.region }); };
            const done = Math.random() * 100 <= o.prob ? Ops.apply(d, o, region) : null;
            d.film({ t: 'op', to: o.region, by: o.cc, was: victim, ok: !!done, icon: op.icon });
            if (done) {
                say(o.cc, true, `${op.icon} ${op.name} (${region.name}): удалось. ${done}`);
                say(victim, false, `${op.icon} ${region.name}: ${done} Исполнителей не нашли.`);
                continue;
            }
            Diplomacy.changeRelation(d, o.cc, victim, OPS_RULES.CAUGHT_RELATION);
            const c = d.countries[o.cc];
            c.influence = Math.max(0, c.influence - OPS_RULES.CAUGHT_INFLUENCE);
            say(o.cc, false, `${op.icon} ${op.name} (${region.name}): провал, агентов поймали. ${d.countries[victim].name}: отношения −${-OPS_RULES.CAUGHT_RELATION}, влияние −${OPS_RULES.CAUGHT_INFLUENCE}.`);
            say(victim, true, `🕶️ Контрразведка: в ${region.name} пойманы агенты — ${d.countries[o.cc].name} готовила: ${op.name.toLowerCase()}.`);
        }
        d.ops = [];
    }

    static apply(d, o, region) {
        if (o.kind === 'sabotage') {
            const key = Ops.target(region);
            if (!key) return 'Но ломать там уже нечего.';
            const plan = DEVELOPMENT[key];
            region.development[key]--;
            if (plan.resource) region.resources[plan.resource] = Math.max(0, region.resources[plan.resource] - plan.gain);
            return `Разрушен один уровень: ${plan.name.toLowerCase()}.`;
        }
        if (o.kind === 'protest') {
            region.unrest = Math.min(1, (region.unrest || 0) + 0.4);
            region.loyalty = Math.max(0.2, region.loyalty - 0.15);
            return 'Начались протесты, лояльность упала.';
        }
        if (o.kind === 'steal') {
            const r = d.countries[o.cc].research;
            if (!r) return 'Но исследование уже закончено.';
            r.remaining = Math.max(1, r.remaining - OPS_RULES.STEAL_TURNS);
            return `Похищены чертежи: ${TECH_TREE[r.id].name}.`;
        }
        for (const unitId of Object.keys(region.army)) region.army[unitId] = Math.floor(region.army[unitId] * (1 - OPS_RULES.BRIBE));
        return 'Часть гарнизона разошлась.';
    }

    // ИИ вредит людям: врагам на войне и тем, кого терпеть не может.
    static planAI(d) {
        for (const human of d.humans) {
            const own = d.getCountryRegions(human);
            if (!own.length) continue;
            for (const c of Object.values(d.countries)) {
                if (!c.alive || !c.playable || d.isHuman(c.id)) continue;
                const war = d.isAtWar(c.id, human);
                if (!war && Diplomacy.relation(d, c.id, human) > OPS_RULES.AI_HOSTILE) continue;
                if (Math.random() >= (war ? OPS_RULES.AI_WAR_CHANCE : OPS_RULES.AI_HOSTILE_CHANCE)) continue;
                const kind = ['sabotage', 'protest', war ? 'bribe' : 'sabotage'][Math.floor(Math.random() * 3)];
                Ops.queue(d, c.id, own[Math.floor(Math.random() * own.length)].id, kind);
            }
        }
    }

    static serialize(d) { return structuredClone(d.ops || []); }
    static valid(x) {
        return Array.isArray(x) && x.every(o => o && CountriesDB[o.cc] && RegionsDB[o.region] && Object.hasOwn(OPS, o.kind)
            && Number.isFinite(o.cost) && o.cost >= 0 && Number.isFinite(o.prob) && o.prob >= 0 && o.prob <= 100);
    }
    static restore(d, x) { d.ops = structuredClone(x); }
}

if (typeof module !== 'undefined' && module.exports) module.exports = { Ops, OPS, OPS_RULES };
