// =====================================================================
// ВРЕМЕНА ГОДА
//
// Один ход — неделя, поэтому зима приходит и уходит сама. В холодных
// краях (севернее SEASONS.COLD_NORTH и южнее COLD_SOUTH на карте — это
// примерно 45-я широта) зимой обороняться легче: снег, короткий день,
// растянутое снабжение у наступающих. В южном полушарии зима — летом.
// =====================================================================
const SEASONS = {
    COLD_NORTH: 266, COLD_SOUTH: 499.6, EQUATOR: 388,   // y на карте (Меркатор)
    WINTER_DEFENSE: 1.15,
    NAMES: [['❄️', 'Зима'], ['🌱', 'Весна'], ['☀️', 'Лето'], ['🍂', 'Осень']],
};

class Seasons {
    // 0 — зима, 1 — весна, 2 — лето, 3 — осень; y — где на карте.
    static of(d, y = 0) {
        const north = Math.floor(((d.currentDate.getMonth() + 1) % 12) / 3);
        return y > SEASONS.EQUATOR ? (north + 2) % 4 : north;
    }

    static winter(d, region) {
        return (region.ly < SEASONS.COLD_NORTH || region.ly > SEASONS.COLD_SOUTH) && Seasons.of(d, region.ly) === 0;
    }

    // Смена времени года — строка в отчёте. Дата сдвинется на неделю сразу после.
    static news(d, events) {
        const next = new Date(d.currentDate);
        next.setDate(next.getDate() + 7);
        const now = Seasons.of(d), then = Seasons.of({ currentDate: next });
        if (now === then) return;
        const [icon, name] = SEASONS.NAMES[then];
        const what = then === 0 ? `Севернее 45-й широты обороняющимся +${Math.round((SEASONS.WINTER_DEFENSE - 1) * 100)}%.`
            : now === 0 ? 'Снег сошёл: зимнего бонуса обороны на севере больше нет.' : '';
        events.push({ type: 'season', message: `${icon} ${name}. ${what}`.trim() });
    }

    static defense(d, region) { return Seasons.winter(d, region) ? SEASONS.WINTER_DEFENSE : 1; }
}

if (typeof module !== 'undefined' && module.exports) module.exports = { Seasons, SEASONS };
