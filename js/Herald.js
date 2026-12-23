// =====================================================================
// ЗАСТАВКА: война, мир, договор
//
// Полоса через весь экран: флаги двух стран сходятся, посередине — что
// случилось. Одновременно на карте между столицами тянется линия. Своё
// решение показываем сразу после нажатия, чужие — в показе хода (Replay).
// Касание закрывает заставку. Флаги грузятся из сети, без неё — цвет страны.
// =====================================================================
class Herald {
    static KINDS = {
        war: { icon: '⚔️', title: 'Война', cls: 'war', ms: 2300 },
        peace: { icon: '🕊️', title: 'Мир', cls: 'peace', ms: 2100 },
        alliance: { icon: '🛡️', title: 'Союз', cls: 'alliance', ms: 1900 },
        pact: { icon: '📜', title: 'Пакт о ненападении', cls: 'treaty', ms: 1600 },
        deal: { icon: '🤝', title: 'Торговый договор', cls: 'treaty', ms: 1600 },
        embargo: { icon: '🚫', title: 'Эмбарго', cls: 'embargo', ms: 1700 },
    };

    static side(data, cc, cls) {
        const c = data.countries[cc];
        const el = document.createElement('div');
        el.className = `herald-side ${cls}`;
        const flag = document.createElement('span');
        flag.className = 'herald-flag';
        flag.style.background = c.color;
        const img = new Image();
        img.alt = '';
        img.addEventListener('error', () => img.remove());
        img.src = `https://flagcdn.com/w160/${cc.toLowerCase()}.png`;
        flag.appendChild(img);
        const name = document.createElement('b');
        name.textContent = c.name;
        el.append(flag, name);
        return el;
    }

    // note — строка под заголовком; wait — чем ждать (Replay.wait, чтобы
    // «Пропустить» обрывало и заставку), иначе свой таймер и касание.
    static async show(data, kind, a, b, { note = '', wait = null, pace = 1 } = {}) {
        const k = Herald.KINDS[kind], root = document.getElementById('herald');
        if (!k || !root || !data.countries[a] || !data.countries[b]) return;
        const token = Herald.token = {};
        root.className = `herald ${k.cls}${wait ? '' : ' solo'}`;
        const mid = document.createElement('div');
        mid.className = 'herald-mid';
        const icon = document.createElement('span');
        icon.className = 'herald-icon';
        icon.textContent = k.icon;
        const title = document.createElement('strong');
        title.textContent = k.title;
        const small = document.createElement('small');
        small.textContent = note;
        mid.append(icon, title);
        const band = document.createElement('div');
        band.className = 'herald-band';
        band.append(Herald.side(data, a, 'a'), mid, Herald.side(data, b, 'b'));
        root.replaceChildren(band);
        if (note) root.appendChild(small);
        root.hidden = false;
        if (wait) await wait(k.ms * pace);
        else await new Promise(resolve => {
            const done = () => { clearTimeout(timer); root.removeEventListener('click', done); resolve(); };
            const timer = setTimeout(done, k.ms);
            root.addEventListener('click', done);
        });
        if (Herald.token !== token) return;     // уже показывают следующую
        root.hidden = true;
        root.replaceChildren();
    }

    static note(data, s) {
        const name = cc => data.countries[cc].name;
        const joined = s.joined || [];
        if (s.t === 'war') return joined.length ? `На стороне ${name(s.was)}: ${joined.map(name).join(', ')}` : `${name(s.by)} начинает войну`;
        if (s.t === 'peace') return 'Бои прекращены';
        return '';
    }
}
