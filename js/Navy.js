// =====================================================================
// ВОЕННЫЙ ФЛОТ: верфи, эскадры в морях, морской бой, блокады
//
// Море поделено на зоны (js/data/SeasDB.js, строит tools/build_map.js):
// у каждой прибрежной области — одно-три моря, у моря — соседние моря;
// на некоторых переходах стоят проливы (js/Shipping.js).
//
// Корабли строятся на верфи порта: одна стройка на порт, класс корабля
// ограничен уровнем порта, объём заказа — корпусами (уровень × HULLS_PER_LEVEL).
// Готовые корабли выходят в выбранное море порта.
//
// Эскадра — корабли страны в одном море. За ход идёт в соседнее море (как
// марш войск в соседнюю область); через пролив — если он для неё открыт
// (хозяину — всегда). Если в море
// встретились воюющие страны — бой: урон по защите, у подлодок бонус против
// надводных кораблей, пока у тех мало противолодочных сил. Слабая сторона
// после боя отходит.
//
// Контроль моря — у кого там сильнее флот. Прибрежная область блокирована,
// если во всех её морях враг сильнее флота хозяина и союзников: порт стоит,
// морская торговля страны падает по доле блокированного берега. Флот у
// берега поддерживает наступление на прибрежную область (обстрел).
//
// Десант — наступление войск из своей прибрежной области на вражеский берег
// через LANDING_RANGE морей. Нужны десантные корабли в море у своего берега
// (каждый везёт carry подразделений) и чтобы в море высадки наш флот был не
// слабее вражеского — считая эскадру, что идёт с десантом. Корабли за ход
// возвращаются; при неудаче возвращаются и уцелевшие войска.
//
// Туман на море: чужие флоты видны у своих берегов, в море со своей эскадрой
// и по соседству с ней, там, где стоит союзный флот, и по данным разведки
// (за деньги, с шансом успеха — как шпионы на суше). Эскадра видит и берег
// своего моря: гарнизоны прибрежных областей открыты.
// =====================================================================
const SHIPS = {
    patrol:    { name: 'Патрульный катер', icon: '🚤', attack: 2, defense: 3, asw: 1, shore: 0, cost: 80e3, upkeep: 15e3, turns: 1, port: 1, hull: 1 },
    corvette:  { name: 'Корвет', icon: '🛥️', attack: 4, defense: 5, asw: 5, shore: 1, cost: 250e3, upkeep: 45e3, turns: 2, port: 1, hull: 2 },
    frigate:   { name: 'Фрегат', icon: '🚢', attack: 7, defense: 9, asw: 7, shore: 2, cost: 600e3, upkeep: 100e3, turns: 3, port: 2, hull: 3 },
    sub:       { name: 'Подводная лодка', icon: '🦈', attack: 11, defense: 4, asw: 3, shore: 0, cost: 700e3, upkeep: 110e3, turns: 3, port: 2, hull: 3, tech: 'submarines', sub: true },
    destroyer: { name: 'Эсминец', icon: '🛳️', attack: 12, defense: 13, asw: 5, shore: 4, cost: 1.4e6, upkeep: 230e3, turns: 4, port: 3, hull: 5 },
    landing:   { name: 'Десантный корабль', icon: '⛴️', attack: 1, defense: 4, asw: 0, shore: 1, cost: 500e3, upkeep: 80e3, turns: 2, port: 1, hull: 3, carry: 25 },
    cruiser:   { name: 'Крейсер', icon: '🔱', attack: 22, defense: 22, asw: 4, shore: 9, cost: 3e6, upkeep: 450e3, turns: 5, port: 4, hull: 8, tech: 'cruisers' },
    nsub:      { name: 'Атомная подлодка', icon: '🐋', attack: 24, defense: 9, asw: 8, shore: 3, cost: 3.2e6, upkeep: 480e3, turns: 5, port: 4, hull: 8, tech: 'nuclearsubs', sub: true, speed: 2 },
    carrier:   { name: 'Авианосец', icon: '🛫', attack: 48, defense: 34, asw: 8, shore: 16, cost: 9e6, upkeep: 1.3e6, turns: 8, port: 5, hull: 20, tech: 'carriers', sight: 2 },
    ssbn:      { name: 'Подводный ракетоносец', icon: '🐳', attack: 14, defense: 9, asw: 5, shore: 0, cost: 12e6, upkeep: 1.6e6, turns: 8, port: 5, hull: 20, tech: 'ssbn', sub: true, speed: 2, strike: 0.5 },
};

const NAVY = {
    SPEED: 1,               // морей за ход: только в соседнее
    HULLS_PER_LEVEL: 4,     // корпусов в одном заказе за уровень порта
    SUB_BONUS: 0.5,         // подлодка против надводных без прикрытия: +50%
    SUB_HUNT: 6,            // сколько противолодочных очков «закрывают» одну подлодку
    LOSS: 0.45,             // доля урона, переходящая в потери
    RETREAT: 0.5,           // после боя отходит сторона слабее этой доли соперника
    BLOCKADE_MIN: 8,        // чтобы блокировать, флот должен быть хоть сколько-то заметным
    BLOCKADE_TRADE: 0.5,    // блокирован весь берег — морская торговля вдвое меньше
    SHORE_PER: 0.01,        // обстрел: +1% к удару за очко огня с моря
    SHORE_MAX: 0.25,
    AI_SHARE: 0.12,         // ИИ держит флот такой доли силы армии (× характер; на войне — вдвое)
    RECON_COST: 50e3,       // морская разведка
    RECON_TURNS: 4,         // сколько ходов держатся её данные
    LANDING_RANGE: 3,       // десант: через сколько морей от своего берега можно высадиться
    LANDING_PENALTY: 0.2,   // высадка с воды слабее удара по суше
};

class Navy {
    static init(d) { d.navy = {}; d.shipyard = []; d.navalOrders = []; d.blockSeen = {}; d.seaIntel = {}; d.navalRecon = []; }

    static emptyFleet() { return Object.fromEntries(Object.keys(SHIPS).map(k => [k, 0])); }

    // --- моря -------------------------------------------------------------
    static zones() { return (typeof SeasDB !== 'undefined' && SeasDB.zones) || {}; }
    static seasOf(regionId) { return (typeof SeasDB !== 'undefined' && SeasDB.coast[regionId]?.seas) || []; }

    // Сколько морей за ход проходят корабли: по самому медленному из них.
    static speed(ships) {
        const kinds = Object.keys(ships || {}).filter(k => ships[k] > 0 && SHIPS[k]);
        return kinds.length ? Math.min(...kinds.map(k => SHIPS[k].speed || NAVY.SPEED)) : NAVY.SPEED;
    }

    // Куда эскадра дойдёт за ход через открытые проливы.
    static reachable(d, cc, from, steps = NAVY.SPEED) {
        const out = new Set();
        let frontier = [from];
        const seen = new Set([from]);
        for (let step = 0; step < steps; step++) {
            const next = [];
            for (const z of frontier) for (const n of Navy.zones()[z]?.adj || []) {
                if (seen.has(n) || !Navy.canPass(d, cc, z, n)) continue;
                seen.add(n); out.add(n); next.push(n);
            }
            frontier = next;
        }
        return out;
    }
    static strait(a, b) { return (typeof SeasDB !== 'undefined' && SeasDB.straits[[a, b].sort().join('|')]) || null; }

    // Можно ли эскадре страны cc пройти из a в b за ход.
    static canPass(d, cc, a, b) {
        const zone = Navy.zones()[a];
        if (!zone || !zone.adj.includes(b)) return false;
        const s = Navy.strait(a, b);
        return !s || !Shipping.passage(d, s, cc).blocked;
    }

    // --- силы ----------------------------------------------------------------
    static fleet(d, zone, cc) { return (d.navy[zone] && d.navy[zone][cc]) || null; }

    static fleets(d, cc) {
        const out = [];
        for (const [zone, byCc] of Object.entries(d.navy)) if (byCc[cc]) out.push({ zone, cc, ships: byCc[cc] });
        return out;
    }

    static count(ships) { return Object.values(ships || {}).reduce((a, n) => a + n, 0); }

    static power(ships) {
        let p = 0;
        for (const [k, n] of Object.entries(ships || {})) if (SHIPS[k]) p += n * (SHIPS[k].attack + SHIPS[k].defense) / 2;
        return Math.round(p);
    }

    static totalPower(d, cc) { return Navy.fleets(d, cc).reduce((s, f) => s + Navy.power(f.ships), 0); }

    static upkeep(d, cc) {
        let sum = 0;
        for (const f of Navy.fleets(d, cc)) for (const [k, n] of Object.entries(f.ships)) sum += n * SHIPS[k].upkeep;
        return sum;
    }

    // Сила стороны в море: страна с союзниками.
    static sidePower(d, zone, cc) {
        let p = 0;
        for (const [x, ships] of Object.entries(d.navy[zone] || {})) if (x === cc || Diplomacy.isAllied(d, x, cc)) p += Navy.power(ships);
        return p;
    }

    // Самый сильный враг страны cc в море (с учётом его союзников).
    static enemyPower(d, zone, cc) {
        let best = 0;
        for (const x of Object.keys(d.navy[zone] || {})) if (d.isAtWar(x, cc)) best = Math.max(best, Navy.sidePower(d, zone, x));
        return best;
    }

    // Кто держит море: страна с самым сильным флотом.
    static controller(d, zone) {
        let best = null, bp = 0;
        for (const [x, ships] of Object.entries(d.navy[zone] || {})) { const p = Navy.power(ships); if (p > bp) { bp = p; best = x; } }
        return best;
    }

    // Прибрежные области моря (таблица строится один раз на игру).
    static shore(zone) {
        if (!Navy.shoreMap) {
            Navy.shoreMap = {};
            for (const [id, c] of Object.entries((typeof SeasDB !== 'undefined' && SeasDB.coast) || {})) {
                for (const z of c.seas) (Navy.shoreMap[z] || (Navy.shoreMap[z] = [])).push(id);
            }
        }
        return Navy.shoreMap[zone] || [];
    }

    // Области, за берегом которых следит наш флот: гарнизон виден, как
    // после разведки.
    static watched(d, cc) {
        const out = new Set();
        for (const f of Navy.fleets(d, cc)) for (const id of Navy.shore(f.zone)) out.add(id);
        return out;
    }

    // --- туман ----------------------------------------------------------------
    // Моря, где страна видит чужие флоты: у своих берегов, со своей эскадрой
    // и рядом с ней, где стоит союзный флот, и по свежей разведке.
    static sight(d, cc) {
        const out = new Set();
        for (const r of d.getCountryRegions(cc)) for (const z of Navy.seasOf(r.id)) out.add(z);
        for (const [zone, byCc] of Object.entries(d.navy)) {
            if (byCc[cc]) {
                // авианосец поднимает разведчиков: видно на море дальше
                let ring = [zone];
                const far = Math.max(1, ...Object.keys(byCc[cc]).filter(k => byCc[cc][k] > 0).map(k => SHIPS[k].sight || 1));
                out.add(zone);
                for (let i = 0; i < far; i++) { ring = ring.flatMap(z => Navy.zones()[z]?.adj || []); for (const n of ring) out.add(n); }
            }
            else if (Object.keys(byCc).some(x => Diplomacy.isAllied(d, x, cc))) out.add(zone);
        }
        for (const [zone, until] of Object.entries(d.seaIntel?.[cc] || {})) if (until >= d.turn) out.add(zone);
        return out;
    }

    // Флоты в море глазами страны: свои и союзные — всегда, прочие — если видно.
    static visible(d, cc, zone, sight = Navy.sight(d, cc)) {
        const seen = sight.has(zone);
        return Object.entries(d.navy[zone] || {}).filter(([x]) => x === cc || seen || Diplomacy.isAllied(d, x, cc));
    }

    // Шанс разведки: чем сильнее чужие флоты в море, тем труднее.
    static reconChance(d, cc, zone) {
        let p = 0;
        for (const [x, ships] of Object.entries(d.navy[zone] || {})) if (x !== cc) p += Navy.power(ships);
        return Math.max(25, 90 - Math.floor(p / 4));
    }

    static intelUntil(d, cc, zone) {
        const until = d.seaIntel?.[cc]?.[zone];
        return until !== undefined && until >= d.turn ? until : null;
    }

    static queueRecon(d, cc, zone) {
        const c = d.countries[cc];
        if (d.gameOver || !c || !Navy.zones()[zone]) return { ok: false, reason: 'Нельзя' };
        if (d.navalRecon.some(o => o.cc === cc && o.zone === zone)) return { ok: false, reason: 'Разведка уже в плане' };
        if (c.money < NAVY.RECON_COST) return { ok: false, reason: `Недостаточно средств для разведки (${NAVY.RECON_COST / 1e3}K)` };
        c.money -= NAVY.RECON_COST;
        d.navalRecon.push({ cc, zone, cost: NAVY.RECON_COST, prob: Navy.reconChance(d, cc, zone) });
        return { ok: true };
    }

    static cancelRecon(d, cc, zone) {
        const i = d.navalRecon.findIndex(o => o.cc === cc && o.zone === zone);
        if (i < 0) return { ok: false, reason: 'Нечего отменять' };
        const [o] = d.navalRecon.splice(i, 1);
        d.countries[cc].money += o.cost;
        return { ok: true, refund: o.cost };
    }

    // --- блокада --------------------------------------------------------------
    static blockaded(d, region) {
        const seas = Navy.seasOf(region.id);
        if (!seas.length || !d.enemiesOf(region.owner).length) return false;
        return seas.every(z => { const e = Navy.enemyPower(d, z, region.owner); return e >= NAVY.BLOCKADE_MIN && e > Navy.sidePower(d, z, region.owner); });
    }

    // Доля берега страны под блокадой (по длине берега).
    static blockadeShare(d, cc) {
        // блокада бывает только на войне — мирным странам и считать нечего
        if (!d.enemiesOf(cc).length) return 0;
        let all = 0, shut = 0;
        for (const r of d.getCountryRegions(cc)) {
            const km = Navy.seasOf(r.id).length ? (RegionsDB[r.id]?.coast || 0) : 0;
            if (!km) continue;
            all += km;
            if (Navy.blockaded(d, r)) shut += km;
        }
        return all ? shut / all : 0;
    }

    static tradeFactor(d, cc) { return 1 - NAVY.BLOCKADE_TRADE * Navy.blockadeShare(d, cc); }

    // Огонь с моря по прибрежной области: флот нападающих в её морях, если
    // там он не слабее флота обороны. Бонус к удару.
    static shoreBonus(d, region, attackers) {
        let fire = 0;
        for (const z of Navy.seasOf(region.id)) {
            const def = Navy.sidePower(d, z, region.owner);
            for (const cc of attackers) {
                const ships = Navy.fleet(d, z, cc);
                if (!ships || Navy.power(ships) < def) continue;
                for (const [k, n] of Object.entries(ships)) fire += n * SHIPS[k].shore;
            }
        }
        return Math.min(NAVY.SHORE_MAX, fire * NAVY.SHORE_PER);
    }

    // --- десант ----------------------------------------------------------------
    // Моря у берега области, где стоят наши десантные корабли.
    static landingBase(d, cc, regionId) {
        return Navy.seasOf(regionId).filter(z => (Navy.fleet(d, z, cc)?.landing || 0) > 0);
    }

    // Сколько подразделений ещё поместится: корабли в море минус уже
    // назначенные на этот ход высадки и корабли, уходящие в поход.
    static landingRoom(d, cc, zone) {
        const ships = (Navy.fleet(d, zone, cc)?.landing || 0) - (Navy.ordered(d, cc, zone).landing || 0);
        const used = d.orders.attacks.filter(o => o.country === cc && o.landing === zone).reduce((s, o) => s + Object.values(o.forces).reduce((a, n) => a + n, 0), 0);
        return Math.max(0, ships * SHIPS.landing.carry - used);
    }

    // Наш флот у берега высадки не слабее вражеского (эскадра десанта — с ним).
    static covered(d, cc, base, sea) {
        const own = Navy.sidePower(d, sea, cc) + (base === sea ? 0 : Navy.power(Navy.fleet(d, base, cc)));
        return own >= Navy.enemyPower(d, sea, cc);
    }

    // Куда можно высадиться из области: { область: море погрузки }.
    static landingTargets(d, regionId) {
        const region = d.regions[regionId], cc = region && region.owner;
        const out = {};
        if (!region || !d.enemiesOf(cc).length) return out;
        const near = new Set(d.getNeighbors(regionId));
        for (const base of Navy.landingBase(d, cc, regionId)) {
            if (Navy.landingRoom(d, cc, base) <= 0) continue;
            for (const sea of [base, ...Navy.reachable(d, cc, base, NAVY.LANDING_RANGE)]) {
                for (const id of Navy.shore(sea)) {
                    const other = d.regions[id];
                    if (id in out || near.has(id) || !other || !d.isAtWar(cc, other.owner) || !Navy.covered(d, cc, base, sea)) continue;
                    out[id] = base;
                }
            }
        }
        return out;
    }

    static queueLanding(d, cc, fromId, toId, forces) {
        if (d.gameOver || !d.validateForces(fromId, forces, cc)) return { ok: false, reason: 'Недоступный состав войск' };
        const base = Navy.landingTargets(d, fromId)[toId];
        if (!base) return { ok: false, reason: 'Туда не высадиться: нужны десантные корабли у своего берега и господство в море' };
        if (d.cheatMode && d.regions[toId].owner === d.playerCountry && cc !== d.playerCountry) return { ok: false, reason: 'Режим бога защищает территории игрока' };
        const n = Object.values(forces).reduce((s, x) => s + x, 0), room = Navy.landingRoom(d, cc, base);
        if (n > room) return { ok: false, reason: `На корабли поместится ${room} подразделений` };
        d.orders.attacks.push({
            transportCost: 0, transportInfluence: 0, landing: base,
            country: cc, from: fromId, to: toId, forces: { ...forces },
            text: `[Десант] ${d.regions[fromId].name} ➔ ${d.regions[toId].name} (${d.describeForces(forces)})`,
        });
        return { ok: true };
    }

    // Перед боями: морской бой уже прошёл. Нет кораблей, пути или прикрытия —
    // десант не выходит, войска остаются дома.
    static launchLandings(d, logs) {
        d.orders.attacks = d.orders.attacks.filter(o => {
            if (!o.landing) return true;
            const n = Object.values(o.forces).reduce((s, x) => s + x, 0);
            const ships = Navy.fleet(d, o.landing, o.country)?.landing || 0;
            const seas = [o.landing, ...Navy.reachable(d, o.country, o.landing, NAVY.LANDING_RANGE)];
            const ok = ships * SHIPS.landing.carry >= n
                && seas.some(z => Navy.shore(z).includes(o.to) && Navy.covered(d, o.country, o.landing, z));
            if (!ok && d.isHuman(o.country)) logs.push({ for: o.country, success: false, message: `⛴️ Десант в ${d.regions[o.to]?.name || 'область'} не вышел: ${ships * SHIPS.landing.carry < n ? 'не хватает десантных кораблей' : 'море держит враг или путь закрыт'}. Войска остались на месте.` });
            return ok;
        });
    }

    // Штраф высадки: по доле войск, идущих с воды.
    static landingFactor(orders) {
        const size = o => Object.values(o.forces || {}).reduce((s, n) => s + (n || 0), 0);
        const all = orders.reduce((s, o) => s + size(o), 0);
        const wet = orders.filter(o => o.landing).reduce((s, o) => s + size(o), 0);
        return all ? 1 - NAVY.LANDING_PENALTY * wet / all : 1;
    }

    // Ракетоносец у берега области: во сколько обходится влияние удара.
    static strikeFactor(d, cc, regionId) {
        const near = new Set(Navy.seasOf(regionId).flatMap(z => [z, ...(Navy.zones()[z]?.adj || [])]));
        return [...near].some(z => (Navy.fleet(d, z, cc)?.ssbn || 0) > 0) ? SHIPS.ssbn.strike : 1;
    }

    // --- верфь -----------------------------------------------------------------
    static yardOf(d, regionId) { return d.shipyard.find(o => o.region === regionId) || null; }

    // Что можно заказать в порту: класс по уровню порта и технологиям.
    static buildable(d, regionId, type) {
        const region = d.regions[regionId], ship = SHIPS[type];
        if (!region || !ship) return { ok: false, reason: 'Нельзя' };
        const level = region.development.port || 0;
        if (!level || !Navy.seasOf(regionId).length) return { ok: false, reason: 'Нужен порт' };
        if (level < ship.port) return { ok: false, reason: `Нужен порт ${ship.port}-го уровня` };
        if (ship.tech && !Tech.has(d.countries[region.owner], ship.tech)) return { ok: false, reason: `Сначала исследуйте: ${TECH_TREE[ship.tech].name}` };
        if (Navy.yardOf(d, regionId)) return { ok: false, reason: 'Верфь занята' };
        return { ok: true, max: Math.max(1, Math.floor(level * NAVY.HULLS_PER_LEVEL / ship.hull)) };
    }

    static build(d, cc, regionId, type, n, zone) {
        const region = d.regions[regionId];
        if (d.gameOver || !region || region.owner !== cc) return { ok: false, reason: 'Нельзя' };
        const can = Navy.buildable(d, regionId, type);
        if (!can.ok) return can;
        if (!Number.isSafeInteger(n) || n < 1 || n > can.max) return { ok: false, reason: `За один заказ — до ${can.max}` };
        const seas = Navy.seasOf(regionId);
        zone = seas.includes(zone) ? zone : seas[0];
        const cost = SHIPS[type].cost * n;
        const c = d.countries[cc];
        if (c.money < cost) return { ok: false, reason: 'Недостаточно средств' };
        c.money -= cost;
        d.shipyard.push({ cc, region: regionId, type, n, left: SHIPS[type].turns, cost, zone });
        return { ok: true, cost, turns: SHIPS[type].turns };
    }

    static cancelBuild(d, cc, regionId) {
        const i = d.shipyard.findIndex(o => o.region === regionId && o.cc === cc);
        if (i < 0) return { ok: false, reason: 'Нечего отменять' };
        const [o] = d.shipyard.splice(i, 1);
        d.countries[cc].money += o.cost;
        return { ok: true, refund: o.cost };
    }

    // --- приказы ---------------------------------------------------------------
    static move(d, cc, from, to, ships) {
        const fleet = Navy.fleet(d, from, cc);
        if (d.gameOver || !fleet) return { ok: false, reason: 'Здесь нет вашего флота' };
        if (!Navy.reachable(d, cc, from, Navy.speed(ships)).has(to)) return { ok: false, reason: 'Туда не дойти за ход: только в соседнее море (атомным подлодкам — через одно), через открытые проливы' };
        const busy = Navy.ordered(d, cc, from);
        // корабли, что везут десант в этот ход, в поход не уйдут
        busy.landing = (fleet.landing || 0) - Math.floor(Navy.landingRoom(d, cc, from) / SHIPS.landing.carry);
        const sending = {};
        let total = 0;
        for (const [k, n] of Object.entries(ships || {})) {
            if (!SHIPS[k] || !Number.isSafeInteger(n) || n < 0 || n > (fleet[k] || 0) - (busy[k] || 0)) return { ok: false, reason: 'Столько кораблей нет' };
            if (n) { sending[k] = n; total += n; }
        }
        if (!total) return { ok: false, reason: 'Выберите корабли' };
        d.navalOrders.push({ cc, from, to, ships: sending });
        return { ok: true };
    }

    static ordered(d, cc, from) {
        const out = {};
        for (const o of d.navalOrders) if (o.cc === cc && o.from === from) for (const [k, n] of Object.entries(o.ships)) out[k] = (out[k] || 0) + n;
        return out;
    }

    static cancelMove(d, cc, from, to) {
        const before = d.navalOrders.length;
        d.navalOrders = d.navalOrders.filter(o => !(o.cc === cc && o.from === from && o.to === to));
        return { ok: d.navalOrders.length < before };
    }

    static add(d, zone, cc, ships) {
        const byCc = d.navy[zone] || (d.navy[zone] = {});
        const fleet = byCc[cc] || (byCc[cc] = Navy.emptyFleet());
        for (const [k, n] of Object.entries(ships)) fleet[k] = (fleet[k] || 0) + n;
    }

    static take(d, zone, cc, ships) {
        const fleet = Navy.fleet(d, zone, cc);
        if (!fleet) return;
        for (const [k, n] of Object.entries(ships)) fleet[k] = Math.max(0, (fleet[k] || 0) - n);
        Navy.tidy(d, zone, cc);
    }

    static tidy(d, zone, cc) {
        const byCc = d.navy[zone];
        if (!byCc) return;
        if (byCc[cc] && !Navy.count(byCc[cc])) delete byCc[cc];
        if (!Object.keys(byCc).length) delete d.navy[zone];
    }

    // --- ход -------------------------------------------------------------------
    // Верфи, походы, бои. Возвращает записи для отчётов людей.
    static resolve(d) {
        const logs = [];
        const name = cc => d.countries[cc].name;
        const zname = z => Navy.zones()[z]?.name || z;

        // 1. верфи
        for (const o of [...d.shipyard]) {
            const region = d.regions[o.region];
            if (!region || region.owner !== o.cc || !d.countries[o.cc]?.alive) {
                d.shipyard.splice(d.shipyard.indexOf(o), 1);
                if (d.countries[o.cc]?.alive) d.countries[o.cc].money += o.cost;
                if (d.isHuman(o.cc)) logs.push({ for: o.cc, success: false, message: `⚓ Стройка кораблей в ${region ? region.name : 'порту'} сорвана: порт потерян. Деньги возвращены.` });
                continue;
            }
            if (--o.left > 0) continue;
            d.shipyard.splice(d.shipyard.indexOf(o), 1);
            Navy.add(d, o.zone, o.cc, { [o.type]: o.n });
            if (d.isHuman(o.cc)) d.film({ t: 'launch', cc: o.cc, zone: o.zone, icon: SHIPS[o.type].icon });
            if (d.isHuman(o.cc)) logs.push({ for: o.cc, success: true, message: `⚓ Верфь ${region.name}: спущено на воду ${o.n} × ${SHIPS[o.type].icon} ${SHIPS[o.type].name} — ${zname(o.zone)}.` });
        }

        // 2. походы (пролив могли закрыть за ход — тогда стоим)
        for (const o of d.navalOrders) {
            if (!Navy.reachable(d, o.cc, o.from, Navy.speed(o.ships)).has(o.to)) {
                if (d.isHuman(o.cc)) logs.push({ for: o.cc, success: false, message: `⚓ Поход в ${zname(o.to)} не состоялся: путь закрыт.` });
                continue;
            }
            const fleet = Navy.fleet(d, o.from, o.cc);
            if (!fleet) continue;
            const moved = {};
            for (const [k, n] of Object.entries(o.ships)) moved[k] = Math.min(n, fleet[k] || 0);
            Navy.take(d, o.from, o.cc, moved);
            Navy.add(d, o.to, o.cc, moved);
            d.film({ t: 'sail', cc: o.cc, from: o.from, to: o.to });
        }
        d.navalOrders = [];

        // 3. бои: в каждом море — пары воюющих, сильные первыми
        for (const zone of Object.keys(d.navy)) {
            for (let guard = 0; guard < 6; guard++) {
                const here = Object.keys(d.navy[zone] || {});
                let pair = null;
                for (const a of here) for (const b of here) if (a < b && d.isAtWar(a, b)) {
                    const w = Navy.power(d.navy[zone][a]) + Navy.power(d.navy[zone][b]);
                    if (!pair || w > pair.w) pair = { a, b, w };
                }
                if (!pair) break;
                Navy.battle(d, zone, pair.a, pair.b, logs);
            }
        }

        // 4. разведка — уже после походов и боёв: данные о том, что там сейчас
        for (const o of d.navalRecon) {
            if (!d.countries[o.cc]?.alive) continue;
            if (Math.random() * 100 > o.prob && !Grand.has(d, o.cc, 'satellite')) {
                if (d.isHuman(o.cc)) logs.push({ for: o.cc, success: false, message: `🔭 Разведка в ${zname(o.zone)} не удалась: разведчиков заметили и отогнали.` });
                continue;
            }
            (d.seaIntel[o.cc] || (d.seaIntel[o.cc] = {}))[o.zone] = d.turn + NAVY.RECON_TURNS;
            if (!d.isHuman(o.cc)) continue;
            const seen = Object.entries(d.navy[o.zone] || {}).filter(([x]) => x !== o.cc);
            const list = seen.map(([x, s]) => `${name(x)} — ${Object.entries(s).filter(([, n]) => n).map(([k, n]) => `${n} ${SHIPS[k].icon}`).join(' ')} (сила ${Navy.power(s)})`).join('; ');
            logs.push({ for: o.cc, success: true, message: `🔭 Разведка в ${zname(o.zone)}: ${list || 'чужих флотов нет'}. Данные — на ${NAVY.RECON_TURNS} хода.` });
        }
        d.navalRecon = [];
        return logs;
    }

    // Урон стороны x по стороне y.
    static damage(x, y) {
        let subsY = 0, shipsY = 0, aswX = 0, subsX = 0, aswY = 0;
        for (const [k, n] of Object.entries(y)) { shipsY += n; if (SHIPS[k].sub) subsY += n; aswY += n * SHIPS[k].asw; }
        for (const [k, n] of Object.entries(x)) { aswX += n * SHIPS[k].asw; if (SHIPS[k].sub) subsX += n; }
        const subShare = shipsY ? subsY / shipsY : 0;
        // сколько вражеских подлодок накрывает наше ПЛО
        const hunt = subsY ? Math.min(1, aswX / (subsY * NAVY.SUB_HUNT)) : 1;
        // сколько наших подлодок накрывает ПЛО врага
        const cover = subsX ? Math.min(1, aswY / (subsX * NAVY.SUB_HUNT)) : 1;
        let dmg = 0;
        for (const [k, n] of Object.entries(x)) {
            const s = SHIPS[k];
            if (s.sub) dmg += n * s.attack * (1 + NAVY.SUB_BONUS * (1 - cover)) * (1 - subShare * 0.5);
            else dmg += n * (s.attack * (1 - subShare) + s.asw * subShare * hunt);
        }
        return dmg;
    }

    static battle(d, zone, a, b, logs) {
        const A = d.navy[zone][a], B = d.navy[zone][b];
        const defense = f => Object.entries(f).reduce((s, [k, n]) => s + n * SHIPS[k].defense, 0);
        const dA = Navy.damage(A, B), dB = Navy.damage(B, A);
        const lossA = NAVY.LOSS * dB / (dB + defense(A)), lossB = NAVY.LOSS * dA / (dA + defense(B));
        const sink = (f, share) => {
            const lost = {};
            for (const [k, n] of Object.entries(f)) {
                if (!n) continue;
                const exact = n * share;
                const m = Math.min(n, Math.floor(exact) + (Math.random() < exact % 1 ? 1 : 0));
                if (m) { f[k] -= m; lost[k] = m; }
            }
            return lost;
        };
        const lostA = sink(A, lossA), lostB = sink(B, lossB);
        d.film({ t: 'sea', zone, a, b });
        const zname = Navy.zones()[zone]?.name || zone;
        const list = lost => Object.entries(lost).map(([k, n]) => `${n} ${SHIPS[k].icon}`).join(' ') || 'нет';
        Navy.tidy(d, zone, a); Navy.tidy(d, zone, b);
        const pA = Navy.power(Navy.fleet(d, zone, a)), pB = Navy.power(Navy.fleet(d, zone, b));
        let retreat = null;
        if (pA < pB * NAVY.RETREAT) retreat = a; else if (pB < pA * NAVY.RETREAT) retreat = b;
        let where = null;
        if (retreat && Navy.fleet(d, zone, retreat)) where = Navy.withdraw(d, zone, retreat);
        for (const [me, foe, lostMe, lostFoe] of [[a, b, lostA, lostB], [b, a, lostB, lostA]]) {
            if (!d.isHuman(me)) continue;
            const tail = retreat === me ? (where ? ` Эскадра отошла в ${Navy.zones()[where].name}.` : ' Отступать некуда — эскадра разбита.')
                : retreat === foe ? ' Противник отступил — море за нами.' : '';
            logs.push({ for: me, success: retreat === foe, message: `⚓ Бой в море (${zname}) с флотом ${d.countries[foe].name}: наши потери — ${list(lostMe)}, у противника — ${list(lostFoe)}.${tail}` });
        }
    }

    // Отход: в соседнее море без врагов, лучше — к своему берегу. Некуда — флот гибнет.
    static withdraw(d, zone, cc) {
        const ships = Navy.fleet(d, zone, cc);
        const home = new Set(d.getCountryRegions(cc).flatMap(r => Navy.seasOf(r.id)));
        const options = (Navy.zones()[zone]?.adj || []).filter(z => Navy.canPass(d, cc, zone, z) && Navy.enemyPower(d, z, cc) === 0);
        const to = options.find(z => home.has(z)) || options[0] || null;
        delete d.navy[zone][cc];
        Navy.tidy(d, zone, cc);
        if (to) Navy.add(d, to, cc, ships);
        return to;
    }

    // Мёртвые страны теряют флот; игроку — о блокаде и её снятии.
    static endTurn(d, events) {
        for (const [cc, zones] of Object.entries(d.seaIntel)) {
            for (const [z, until] of Object.entries(zones)) if (until < d.turn) delete zones[z];
            if (!Object.keys(zones).length) delete d.seaIntel[cc];
        }
        for (const zone of Object.keys(d.navy)) for (const cc of Object.keys(d.navy[zone])) {
            if (!d.countries[cc]?.alive || !d.regionsByCountry[cc]?.length) { delete d.navy[zone][cc]; Navy.tidy(d, zone, cc); }
        }
        for (const cc of d.humans) {
            const share = Navy.blockadeShare(d, cc);
            const was = d.blockSeen[cc] || 0;
            if (share > 0 && was === 0) events.push({ type: 'blockade', for: cc, message: `⚓ Враг блокирует наш берег (${Math.round(share * 100)}%): порты стоят, морская торговля падает. Нужен флот сильнее вражеского в этих морях.` });
            else if (share === 0 && was > 0) events.push({ type: 'blockade', for: cc, message: '⚓ Блокада снята: порты снова работают.' });
            if (share) d.blockSeen[cc] = share; else delete d.blockSeen[cc];
        }
    }

    // --- ИИ ----------------------------------------------------------------------
    // Строит флот, если есть верфь (порт): держит его соразмерным армии, на
    // войне — вдвое больше. На войне идёт к берегам врага, где тот слабее,
    // и уходит домой от сильного; в мире возвращается к своим берегам.
    static planAI(d, ai) {
        const zones = Navy.zones();
        for (const c of Object.values(d.countries)) {
            if (!c.alive || d.isHuman(c.id) || !d.regionsByCountry[c.id]?.length) continue;
            const enemies = d.enemiesOf(c.id);
            const home = new Set(d.getCountryRegions(c.id).flatMap(r => Navy.seasOf(r.id)));
            if (!home.size) continue;
            Navy.aiBuild(d, ai, c, enemies);
            const enemySeas = new Set(enemies.flatMap(e => d.getCountryRegions(e).flatMap(r => Navy.seasOf(r.id))));
            for (const f of Navy.fleets(d, c.id)) {
                // к тому своему берегу, откуда десант достанет до врага
                if (f.ships.landing && enemySeas.size) {
                    const pier = Navy.nearest(d, c.id, f.zone, z => home.has(z) && [z, ...Navy.reachable(d, c.id, z, NAVY.LANDING_RANGE)].some(s => enemySeas.has(s)));
                    const way = pier && pier !== f.zone ? Navy.path(d, c.id, f.zone, pier) : null;
                    if (way && way.length > 1) Navy.move(d, c.id, f.zone, way[1], { landing: f.ships.landing });
                }
                const target = Navy.aiTarget(d, c.id, f.zone, enemies, home);
                if (!target || target === f.zone) continue;
                const way = Navy.path(d, c.id, f.zone, target);
                const step = way[Math.min(NAVY.SPEED, way.length - 1)];
                // десантные корабли держатся своего берега: грузиться им только там
                const ships = { ...f.ships };
                if (home.has(f.zone)) ships.landing = 0;
                if (step && step !== f.zone && zones[f.zone]) Navy.move(d, c.id, f.zone, step, ships);
            }
        }
    }

    // Страны, чей берег в пределах десанта от наших портов.
    static overseas(d, cc) {
        const seas = new Set();
        for (const r of d.getCountryRegions(cc)) {
            if (!(r.development.port > 0)) continue;
            for (const z of Navy.seasOf(r.id)) if (!seas.has(z)) { seas.add(z); for (const s of Navy.reachable(d, cc, z, NAVY.LANDING_RANGE)) seas.add(s); }
        }
        const out = new Set();
        for (const z of seas) for (const id of Navy.shore(z)) { const r = d.regions[id]; if (r && r.owner !== cc && d.countries[r.owner].playable) out.add(r.owner); }
        return [...out];
    }

    // Где ИИ собирает десант: своя область у моря, где стоят его корабли и
    // откуда видно берег врага; из нескольких — с самой большой армией.
    static staging(d, cc) {
        const own = d.getCountryRegions(cc).filter(r => Object.keys(Navy.landingTargets(d, r.id)).length);
        return own.length ? own.reduce((a, b) => (d.armyPower(b.army, cc) > d.armyPower(a.army, cc) ? b : a)) : null;
    }

    // Десант ИИ: из области с кораблями — на самый слабый берег врага, если
    // перевес не меньше обычного для наступления.
    static aiLand(d, ai, country, enemySet) {
        for (const region of d.getCountryRegions(country.id)) {
            const targets = Navy.landingTargets(d, region.id);
            const ids = Object.keys(targets).filter(id => enemySet.has(d.regions[id].owner) && !(d.cheatMode && d.regions[id].owner === d.playerCountry));
            if (!ids.length) continue;
            const have = d.getAvailableArmy(region.id);
            let best = null;
            for (const id of ids) {
                let room = Navy.landingRoom(d, country.id, targets[id]);
                const forces = d.emptyArmy();
                // сначала — самые сильные в наступлении
                for (const unitId of Object.keys(UnitsDB).sort((a, b) => UnitsDB[b].baseAttack - UnitsDB[a].baseAttack)) {
                    const n = Math.min(room, Math.floor(Math.max(0, have[unitId] || 0) * (1 - AI_RULES.FRONT_GARRISON)));
                    forces[unitId] = n; room -= n;
                }
                const power = d.sidePower(forces, country.id, 'baseAttack', d.regions[id].army) * (1 - NAVY.LANDING_PENALTY) * (1 + Navy.shoreBonus(d, d.regions[id], [country.id]));
                const ratio = power / ai.estimateDefense(d.regions[id], forces);
                if (!best || ratio > best.ratio) best = { id, forces, ratio };
            }
            if (best && best.ratio >= ai.rule('ATTACK_MARGIN')) Navy.queueLanding(d, country.id, region.id, best.id, best.forces);
        }
    }

    static aiBuild(d, ai, c, enemies) {
        if ((d.turn + c.id.charCodeAt(0)) % 2) return;
        const ports = d.getCountryRegions(c.id).filter(r => (r.development.port || 0) > 0 && Navy.seasOf(r.id).length && !Navy.yardOf(d, r.id));
        if (!ports.length || ai.richness(c) < 1.2) return;
        const want = d.calculateMilitaryPower(c.id) * NAVY.AI_SHARE * World.trait(d, c.id).arms * (enemies.length ? 2 : 1);
        const have = Navy.totalPower(d, c.id) + d.shipyard.filter(o => o.cc === c.id).reduce((s, o) => s + Navy.power({ [o.type]: o.n }), 0);
        if (have >= want) return;
        const port = ports.reduce((a, b) => (b.development.port > a.development.port ? b : a));
        const budget = Math.min(c.money * 0.15, d.countryBalance(c.id).tax * 2);
        // воюем через море — нужны десантные корабли
        const fleets = Navy.fleets(d, c.id);
        const front = enemies.length && d.getCountryRegions(c.id).some(r => d.getNeighbors(r.id).some(id => d.regions[id] && enemies.includes(d.regions[id].owner)));
        const landing = fleets.reduce((s, f) => s + (f.ships.landing || 0), 0);
        const cover = fleets.some(f => Navy.power(f.ships) >= NAVY.BLOCKADE_MIN);
        const order = [...(enemies.length && !front && cover && landing < 4 ? ['landing'] : []),
            'carrier', 'cruiser', 'nsub', 'destroyer', 'sub', 'frigate', 'corvette', 'patrol'];
        for (const type of order) {
            const can = Navy.buildable(d, port.id, type);
            if (!can.ok) continue;
            const n = Math.min(can.max, Math.floor(budget / SHIPS[type].cost));
            if (n >= 1) { Navy.build(d, c.id, port.id, type, n, Navy.seasOf(port.id)[0]); return; }
        }
    }

    // Куда идти эскадре: на войне — к ближайшему морю у берегов врага, где
    // наш флот сильнее; если здесь враг сильнее — домой.
    static aiTarget(d, cc, zone, enemies, home) {
        const mine = Navy.sidePower(d, zone, cc), foe = Navy.enemyPower(d, zone, cc);
        const nearestHome = () => Navy.nearest(d, cc, zone, z => home.has(z));
        if (foe > mine) return nearestHome();
        if (enemies.length) {
            const enemySeas = new Set(enemies.flatMap(e => d.getCountryRegions(e).flatMap(r => Navy.seasOf(r.id))));
            const goal = Navy.nearest(d, cc, zone, z => enemySeas.has(z) && Navy.enemyPower(d, z, cc) < mine * 0.8, 6);
            if (goal) return goal;
        }
        return home.has(zone) ? zone : nearestHome();
    }

    // Поиск в ширину по морям с учётом проливов.
    static nearest(d, cc, from, test, limit = 12) {
        const seen = new Set([from]);
        let frontier = [from];
        for (let depth = 0; depth <= limit && frontier.length; depth++) {
            for (const z of frontier) if (test(z)) return z;
            const next = [];
            for (const z of frontier) for (const n of Navy.zones()[z]?.adj || []) {
                if (seen.has(n) || !Navy.canPass(d, cc, z, n)) continue;
                seen.add(n); next.push(n);
            }
            frontier = next;
        }
        return null;
    }

    static path(d, cc, from, to) {
        const prev = { [from]: null };
        const queue = [from];
        while (queue.length) {
            const z = queue.shift();
            if (z === to) break;
            for (const n of Navy.zones()[z]?.adj || []) {
                if (n in prev || !Navy.canPass(d, cc, z, n)) continue;
                prev[n] = z; queue.push(n);
            }
        }
        if (!(to in prev)) return [from];
        const out = [];
        for (let z = to; z !== null; z = prev[z]) out.unshift(z);
        return out;
    }

    // --- сохранение ------------------------------------------------------------
    static serialize(d) {
        return { navy: structuredClone(d.navy), yard: structuredClone(d.shipyard), orders: structuredClone(d.navalOrders), seen: { ...d.blockSeen },
            intel: structuredClone(d.seaIntel), recon: structuredClone(d.navalRecon) };
    }

    static valid(x) {
        const obj = o => !!o && typeof o === 'object' && !Array.isArray(o);
        const count = n => Number.isSafeInteger(n) && n >= 0;
        const zone = z => !!Navy.zones()[z];
        const ships = s => obj(s) && Object.entries(s).every(([k, n]) => SHIPS[k] && count(n));
        if (!obj(x) || !obj(x.navy) || !Array.isArray(x.yard) || !Array.isArray(x.orders) || !obj(x.seen)) return false;
        return Object.entries(x.navy).every(([z, byCc]) => zone(z) && obj(byCc) && Object.entries(byCc).every(([cc, s]) => CountriesDB[cc] && ships(s)))
            && x.yard.every(o => obj(o) && CountriesDB[o.cc] && RegionsDB[o.region] && SHIPS[o.type] && count(o.n) && count(o.left) && count(o.cost) && zone(o.zone))
            && x.orders.every(o => obj(o) && CountriesDB[o.cc] && zone(o.from) && zone(o.to) && ships(o.ships))
            && (x.intel === undefined || (obj(x.intel) && Object.entries(x.intel).every(([cc, zs]) => CountriesDB[cc] && obj(zs) && Object.entries(zs).every(([z, t]) => zone(z) && Number.isSafeInteger(t)))))
            && (x.recon === undefined || (Array.isArray(x.recon) && x.recon.every(o => obj(o) && CountriesDB[o.cc] && zone(o.zone) && count(o.cost) && Number.isFinite(o.prob) && o.prob >= 0 && o.prob <= 100)));
    }

    // Номера морских зон, которых больше нет на карте (SeasDB.retired: старый
    // номер → зона на том же месте), — в сохранении заменяем на новые.
    static zoneNow(z) { return (typeof SeasDB !== 'undefined' && SeasDB.retired && SeasDB.retired[z]) || z; }

    static remapZones(x) {
        const retired = (typeof SeasDB !== 'undefined' && SeasDB.retired) || {};
        const to = z => retired[z] || z;
        if (!x || typeof x !== 'object' || !Object.keys(retired).length) return x;
        if (x.navy && typeof x.navy === 'object') {
            const navy = {};
            for (const [z, byCc] of Object.entries(x.navy)) {
                const into = navy[to(z)] || (navy[to(z)] = {});
                for (const [cc, ships] of Object.entries(byCc || {})) {
                    const f = into[cc] || (into[cc] = {});
                    for (const [k, n] of Object.entries(ships || {})) f[k] = (f[k] || 0) + n;
                }
            }
            x.navy = navy;
        }
        if (Array.isArray(x.yard)) for (const o of x.yard) if (o) o.zone = to(o.zone);
        if (Array.isArray(x.orders)) x.orders = x.orders.filter(o => o && to(o.from) !== to(o.to)).map(o => ({ ...o, from: to(o.from), to: to(o.to) }));
        if (x.intel && typeof x.intel === 'object') for (const zs of Object.values(x.intel)) {
            for (const z of Object.keys(zs || {})) if (retired[z]) { zs[to(z)] = Math.max(zs[to(z)] || 0, zs[z]); delete zs[z]; }
        }
        if (Array.isArray(x.recon)) x.recon = x.recon.map(o => ({ ...o, zone: to(o.zone) }));
        return x;
    }

    static restore(d, x) {
        d.navy = structuredClone(x.navy); d.shipyard = structuredClone(x.yard);
        d.navalOrders = structuredClone(x.orders); d.blockSeen = { ...x.seen };
        d.seaIntel = structuredClone(x.intel || {}); d.navalRecon = structuredClone(x.recon || []);
    }
}

if (typeof module !== 'undefined' && module.exports) module.exports = { Navy, NAVY, SHIPS };
