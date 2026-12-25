// =====================================================================
// ДВОР: ВСТРЕЧИ, ИНТРИГИ И ТРУДНЫЙ ВЫБОР
//
// Почти каждый ход к правителю кто-то приходит: министр, жена, наследник,
// чужой посол, вдова солдата. Сцена — человек, его слова и два-три ответа с
// честно показанной ценой и шансом. Решение лежит в очереди решений игрока
// (type: 'court'), ответ — команда answerDecision(номер варианта).
//
// ctx — подробности, выбранные при выпадении: who/who2 — id людей двора,
// land — страна, остальное — числа. Последний вариант всегда бесплатный.
// =====================================================================
const COURT = { FIRST_TURN: 1, CHANCE: 0.75, MEMORY: 9 };

const Cr = {
    g: (p, m, f) => (p.sex === 'f' ? f : m),
    chance: n => Math.max(0.08, Math.min(0.92, n)),
    // случайный человек двора по условию
    some: (r, list) => (list.length ? Ruler.pick(r, list) : null),
    kids: r => r.family.filter(p => p.rel !== 'spouse'),
    spouse: r => r.family.find(p => p.rel === 'spouse') || null,
    cost: (d, cc, weeks) => Ruler.cost(d, cc, weeks),
    pay: (d, cc, n) => { d.countries[cc].money -= n; },
    gain: (d, cc, n) => { d.countries[cc].influence = Math.max(0, Math.min(RULES.INFLUENCE_MAX, d.countries[cc].influence + n)); },
    peaceful: (d, cc) => d.neighbourCountries(cc).filter(x => d.countries[x].playable && d.countries[x].alive && !d.isAtWar(x, cc) && !d.isHuman(x)),
    // уволить и взять следующего
    swap(cc, r, p) { const post = p.post; Ruler.drop(r, p.id); return post ? Ruler.fill(cc, r, post) : null; },
    // удар отбит: заговорщики под стражей
    crush(d, cc, r) {
        const names = [];
        for (const id of r.plot ? [...r.plot.members] : []) { const p = Ruler.find(r, id); if (p) { names.push(p.name); Cr.swap(cc, r, p); } }
        Ruler.endPlot(d, r);
        return names.length ? ` Под стражей: ${names.join(', ')}.` : '';
    },
};

const SCENES = {
    // ------------------------------------------------------------- министры
    raise: {
        icon: '💼', title: 'Просьба о прибавке',
        when: (d, cc, r) => { const p = Cr.some(r, r.court.filter(x => x.loyalty < 75)); return p && { who: p.id, cost: Cr.cost(d, cc, 0.4) }; },
        text: (d, cc, r, x, p) => `«Я работаю ночами, а живу в служебной квартире. Дом у озера — это ведь немного за верную службу?»`,
        options: (d, cc, r, x, p) => [
            { label: 'Подарить дом', cost: x.cost, hint: 'верность сильно вырастет', run: () => { Ruler.loyal(p, p.temper === 'greedy' ? 26 : 18); return `${p.name} ${Cr.g(p, 'тронут', 'тронута')} до слёз.`; } },
            { label: 'Пообещать позже', hint: 'верность −4', run: () => { Ruler.loyal(p, -4); return 'Обещание услышано. И запомнено.'; } },
            { label: 'Отказать: времена трудные', hint: 'верность −12, авторитет +3', run: () => { Ruler.loyal(p, -12); Ruler.authority(r, 3); return 'Дверь закрылась чуть громче обычного. Зато народ узнал и одобрил.'; } },
        ],
    },
    rivalry: {
        icon: '⚡', title: 'Ссора министров',
        when: (d, cc, r) => { const a = Cr.some(r, r.court), b = Cr.some(r, r.court.filter(x => x !== a)); return a && b && { who: a.id, who2: b.id }; },
        text: (d, cc, r, x, a, b) => `${a.name} врывается без стука: «Или я, или ${b.name}! ${Cr.g(b, 'Он', 'Она')} метит на ваше место, а вы не видите!» ${b.name} стоит в приёмной и ждёт.`,
        options: (d, cc, r, x, a, b) => [
            { label: `Встать на сторону: ${a.name}`, hint: 'одному +14, другому −16', run: () => { Ruler.loyal(a, 14); Ruler.loyal(b, -16); return `${b.name} молча ${Cr.g(b, 'вышел', 'вышла')} из приёмной.`; } },
            { label: `Встать на сторону: ${b.name}`, hint: 'одному +14, другому −16', run: () => { Ruler.loyal(b, 14); Ruler.loyal(a, -16); return `${a.name} ${Cr.g(a, 'хлопнул', 'хлопнула')} дверью.`; } },
            { label: 'Заставить пожать руки', odds: Cr.chance(0.25 + r.authority / 130), hint: 'удастся — обоим +6, нет — обоим −7', run: ok => { Ruler.loyal(a, ok ? 6 : -7); Ruler.loyal(b, ok ? 6 : -7); return ok ? 'Они пожали руки и даже улыбнулись.' : 'Руки пожали. Взгляды говорили другое.'; } },
        ],
    },
    embezzle: {
        icon: '🧾', title: 'Дыра в бюджете',
        when: (d, cc, r) => { const p = Ruler.post(r, 'finance'); return p && ['greedy', 'cunning', 'ambitious'].includes(p.temper) && { who: p.id, money: Cr.cost(d, cc, 0.7) }; },
        text: (d, cc, r, x, p) => `Ревизор кладёт на стол папку: ${Ev.money(x.money)} ушли на счета родственников министра. ${p.name} бледнеет: «Я всё объясню. Половина — ваша».`,
        options: (d, cc, r, x, p) => [
            { label: `Взять деньги и забыть`, hint: `казна +${Ev.money(x.money)}, авторитет −9`, run: () => { Cr.pay(d, cc, -x.money); Ruler.authority(r, -9); Ruler.loyal(p, 10); return 'Деньги вернулись в казну. Но во дворце у стен есть уши.'; } },
            { label: 'Открытый суд', hint: 'новый министр, авторитет +8, двор −4', run: () => { const n = Cr.swap(cc, r, p); Ruler.authority(r, 8); Ruler.everyone(r, -4, n); return `Приговор показали в прямом эфире. Министром стал${n.sex === 'f' ? 'а' : ''} ${n.name}.`; } },
            { label: 'Вернуть всё тихо', hint: `казна +${Ev.money(x.money / 2)}, верность −14`, run: () => { Cr.pay(d, cc, -x.money / 2); Ruler.loyal(p, -14); return `Половину удалось вернуть. ${p.name} теперь вас боится и не прощает.`; } },
        ],
    },
    parade: {
        icon: '🎖️', title: 'Большой парад',
        when: (d, cc, r) => { const p = Ruler.post(r, 'war'); return p && { who: p.id, cost: Cr.cost(d, cc, 0.35) }; },
        text: (d, cc, r, x, p) => `«Дайте мне парад! Танки, самолёты, оркестр. Пусть соседи смотрят и думают».`,
        options: (d, cc, r, x, p) => [
            { label: 'Устроить парад', cost: x.cost, hint: 'авторитет +7, верность +10', run: () => { Ruler.authority(r, 7); Ruler.loyal(p, 10); return 'Окна дрожали, дети махали флажками. Соседи и правда смотрели.'; } },
            { label: 'Деньги — солдатам, а не оркестру', hint: 'верность −5, авторитет +2', run: () => { Ruler.loyal(p, -5); Ruler.authority(r, 2); return 'Солдаты получили новые ботинки. Министр — разочарование.'; } },
        ],
    },
    shine: {
        icon: '🌟', title: 'Ярче вас',
        when: (d, cc, r) => { const p = Cr.some(r, r.court.filter(x => x.skill > 1)); return p && { who: p.id }; },
        text: (d, cc, r, x, p) => `${p.name} ${Cr.g(p, 'произнёс', 'произнесла')} речь, о которой говорит вся страна. В газетах пишут: «Вот кто должен править».`,
        options: (d, cc, r, x, p) => [
            { label: 'Обнять перед камерами', hint: 'верность +13, авторитет −5', run: () => { Ruler.loyal(p, 13); Ruler.authority(r, -5); return 'Красивый кадр. Кто на нём главный — решать зрителям.'; } },
            { label: 'Выдать идеи за свои', hint: 'авторитет +7, верность −18', run: () => { Ruler.authority(r, 7); Ruler.loyal(p, -18); return 'Страна аплодирует вам. Один человек в зале — не аплодирует.'; } },
            { label: 'Отправить в долгую поездку', hint: 'верность −8, влияние +4', run: () => { Ruler.loyal(p, -8); Cr.gain(d, cc, 4); return 'Двенадцать стран за две недели. Шум утих.'; } },
        ],
    },
    resign: {
        icon: '📄', title: 'Прошение об отставке',
        when: (d, cc, r) => { const p = Cr.some(r, r.court.filter(x => x.loyalty < 48)); return p && { who: p.id }; },
        text: (d, cc, r, x, p) => `На столе лист бумаги с подписью. «Я больше не могу в этом участвовать. Отпустите меня».`,
        options: (d, cc, r, x, p) => [
            { label: 'Уговорить остаться', influence: 4, hint: 'верность +18', run: () => { Cr.gain(d, cc, -4); Ruler.loyal(p, 18); return `Проговорили до утра. ${p.name} ${Cr.g(p, 'порвал', 'порвала')} прошение.`; } },
            { label: 'Отпустить с миром', hint: 'придёт новый человек', run: () => { const n = Cr.swap(cc, r, p); return `${p.name} ${Cr.g(p, 'ушёл', 'ушла')}. На смену: ${n.name}.`; } },
            { label: '«Отсюда не уходят»', hint: 'верность −16, остальные +3', run: () => { Ruler.loyal(p, -16); Ruler.everyone(r, 3, p); return 'Остальные притихли и стали усерднее. Но один враг теперь сидит за вашим столом.'; } },
        ],
    },
    accuse: {
        icon: '🗝️', title: 'Донос',
        when: (d, cc, r) => {
            const plot = r.plot && !r.plot.known ? r.plot : null;
            const all = [...r.court, ...r.family.filter(p => p.age >= 18)];
            const real = plot && Ruler.rnd(r) < 0.6 ? Cr.some(r, all.filter(p => plot.members.includes(p.id))) : null;
            const target = real || Cr.some(r, all), by = Cr.some(r, r.court.filter(p => p !== target));
            return d.turn >= RULER.PLOT_FROM && target && by && { who: by.id, who2: target.id };
        },
        text: (d, cc, r, x, a, b) => `${a.name} шепчет: «${b.name} встречается по ночам с военными. Я ${Cr.g(a, 'видел сам', 'видела сама')}». Правда? Или сведение счётов?`,
        options: (d, cc, r, x, a, b) => [
            { label: `Проследить: ${b.name}`, influence: 3, hint: 'спецслужбы проверят', run: () => { Cr.gain(d, cc, -3); return Ruler.watch(d, r, b); } },
            { label: 'Арестовать немедленно', danger: true, hint: 'если ошибётесь — двор испугается', run: () => Ruler.arrest(d, cc, r, b).text },
            { label: 'Доносчиков не слушаю', hint: 'доносчику −8, обвиняемому +5', run: () => { Ruler.loyal(a, -8); Ruler.loyal(b, 5); return `${b.name} ${Cr.g(b, 'узнал', 'узнала')} о разговоре. Уже к вечеру.`; } },
        ],
    },
    leak: {
        icon: '📰', title: 'Утечка',
        when: (d, cc, r) => { const p = Cr.some(r, r.court); return p && { who: p.id }; },
        text: (d, cc, r, x, p) => `Утренняя газета слово в слово пересказывает закрытое совещание. Ваши шутки о соседях — тоже. ${p.name} разводит руками: «Нас было пятеро в комнате».`,
        options: (d, cc, r, x, p) => [
            { label: 'Пошутить над собой в эфире', odds: Cr.chance(0.35 + r.authority / 160), hint: 'удастся — авторитет +8, нет −6', run: ok => { Ruler.authority(r, ok ? 8 : -6); return ok ? 'Страна смеялась вместе с вами.' : 'Никто не засмеялся.'; } },
            { label: 'Найти виноватого', hint: 'авторитет +3, двор −5', run: () => { Ruler.authority(r, 3); Ruler.everyone(r, -5); return 'Всех проверили на детекторе лжи. Обиделись все.'; } },
            { label: 'Сделать вид, что ничего не было', hint: 'авторитет −3', run: () => { Ruler.authority(r, -3); return 'Через неделю забудут. Почти все.'; } },
        ],
    },
    // ------------------------------------------------------------- заговор
    letter: {
        icon: '✉️', title: 'Письмо без подписи',
        when: (d, cc, r) => (d.turn >= RULER.PLOT_FROM && ((r.plot && !r.plot.known && r.plot.power > 25) || Ruler.rnd(r) < 0.12) ? { cost: Cr.cost(d, cc, 0.3) } : null),
        weight: (d, r) => (r.plot && !r.plot.known ? 4 : 1),
        text: () => 'В кармане пальто — записка: «Они уже назначили день. Не верьте тем, кто улыбается». Почерк незнакомый.',
        options: (d, cc, r, x) => [
            { label: 'Удвоить охрану', cost: x.cost, hint: 'заговор, если он есть, отступит', run: () => { if (r.plot) r.plot.power = Ruler.clamp(r.plot.power - 35); return 'У каждой двери по двое. Спать стало спокойнее.'; } },
            { label: 'Устроить ловушку', odds: Cr.chance(0.3 + 0.12 * (Ruler.post(r, 'security') || { skill: 1 }).skill + Ruler.insight(r)), hint: 'удастся — раскроете заговор', run: ok => { if (ok && r.plot) { r.plot.known = true; return 'Сработало! Теперь вы знаете: заговор настоящий. Откройте двор и решите, кого брать.'; } return ok ? 'Никто не попался. Похоже, письмо было чьей-то злой шуткой.' : 'Ловушку заметили. Пусто.'; } },
            { label: 'Сжечь и забыть', hint: 'может, просто шутка', run: () => 'Бумага сгорела за секунду. Мысль осталась.' },
        ],
    },
    showdown: {
        icon: '🕵️', title: 'Имя предателя', forced: true,
        when: (d, cc, r) => { const p = r.plot && r.plot.known && Ruler.find(r, r.plot.lead); return p && !r.plot.told ? { who: p.id, cost: Cr.cost(d, cc, 0.9) } : null; },
        text: (d, cc, r, x, p) => `На фотографии — ${p.name}, ${Ruler.role(p).toLowerCase()}. Рядом люди с оружием. «${Cr.g(p, 'Он', 'Она')} во главе. Готовят ${r.plot && r.plot.kind === 'poison' ? 'яд' : 'переворот'}. Ждём приказа».`,
        options: (d, cc, r, x, p) => [
            { label: 'Взять всех этой ночью', danger: true, odds: Cr.chance(0.4 + 0.1 * (Ruler.post(r, 'security') || { skill: 1 }).skill + r.authority / 300), hint: 'сорвётся — ударят раньше', run: ok => {
                if (ok) { const who = Cr.crush(d, cc, r); Ruler.authority(r, 10); return `К рассвету всё кончено. Авторитет +10.${who}`; }
                r.plot.power = Ruler.clamp(r.plot.power + 25);
                return 'Кто-то предупредил их. Квартиры пусты, заговорщики торопятся.';
            } },
            { label: 'Поговорить и купить верность', cost: x.cost, hint: 'заговор распадётся, авторитет −4', run: () => { Ruler.loyal(p, 45); Ruler.authority(r, -4); Ruler.endPlot(d, r); return `«Вы знали? И не арестовали?» ${p.name} опускает глаза. Заговора больше нет.`; } },
            { label: 'Ждать и следить', hint: 'заговор ослабнет, но останется', run: () => { r.plot.power = Ruler.clamp(r.plot.power - 20); return 'За каждым их шагом теперь смотрят. Но и время идёт.'; } },
        ],
        done: r => { if (r.plot) r.plot.told = true; },
    },
    coup: {
        icon: '🚨', title: 'Переворот', forced: true, dark: true,
        text: (d, cc, r, x, p) => `Три часа ночи. У ворот танки, телефоны молчат. ${p ? `${p.name} говорит по громкой связи: «Всё кончено. Выходите».` : 'Голос в громкоговорителе: «Выходите».'}`,
        options: (d, cc, r, x, p) => {
            const war = Ruler.post(r, 'war'), loyalArmy = war && !(r.plot && r.plot.members.includes(war.id));
            return [
                { label: 'Поднять верные части', danger: true, odds: Cr.chance((loyalArmy ? 0.35 + war.loyalty / 400 : 0.15) + r.authority / 350), hint: 'провал — смерть', run: ok => {
                    if (!ok) { Ruler.die(d, cc, 'coup'); return 'Верных частей оказалось меньше, чем обещали. Свет во дворце погас.'; }
                    const who = Cr.crush(d, cc, r); Ruler.authority(r, 15); return `На рассвете танки развернулись. Авторитет +15.${who}`;
                } },
                { label: 'Выйти в эфир и позвать народ', danger: true, odds: Cr.chance(r.authority / 110 + (r.me.origin === 'tribune' ? 0.1 : 0)), hint: 'всё решит авторитет; провал — смерть', run: ok => {
                    if (!ok) { Ruler.die(d, cc, 'coup'); return 'Площадь осталась пустой.'; }
                    const who = Cr.crush(d, cc, r); Ruler.authority(r, 20); return `К утру вокруг дворца — море людей. Солдаты опустили оружие. Авторитет +20.${who}`;
                } },
                { label: 'Бежать подземным ходом', hint: 'останетесь живы, но власть потеряете', run: () => { Ruler.die(d, cc, 'exile'); return 'Самолёт взлетает без огней. Дворец остаётся внизу.'; } },
            ];
        },
    },
    poison: {
        icon: '🍷', title: 'Горький вкус', forced: true, dark: true,
        text: (d, cc, r, x, p) => `Второй глоток — и зал поплыл. Кто-то кричит «врача!». ${p ? `${p.name} смотрит на вас и не двигается с места.` : 'Лица сливаются в одно.'}`,
        options: (d, cc, r, x, p) => [
            { label: 'Врача, немедленно!', danger: true, odds: Cr.chance(0.35 + r.health / 200 - Math.max(0, r.me.age - 50) / 150), hint: 'всё решит здоровье', run: ok => {
                if (!ok) { Ruler.die(d, cc, 'poison'); return 'Врачи боролись до утра.'; }
                const who = Cr.crush(d, cc, r); r.health = Math.min(r.health, 35); Ruler.authority(r, 10); return `Вы открыли глаза через трое суток. Здоровье подорвано, но вы живы.${who}`;
            } },
            { label: 'Взять противоядие из сейфа', danger: true, odds: Cr.chance(0.3 + 0.13 * (Ruler.post(r, 'security') || { skill: 1 }).skill + Ruler.insight(r)), hint: 'всё решат спецслужбы', run: ok => {
                if (!ok) { Ruler.die(d, cc, 'poison'); return 'Ампула оказалась не от того яда.'; }
                const who = Cr.crush(d, cc, r); r.health = Math.min(r.health, 55); Ruler.authority(r, 8); return `Ампула подошла. Повара допросили, имена у вас на столе.${who}`;
            } },
        ],
    },
    sniper: {
        icon: '🎯', title: 'Человек на крыше', forced: true, dark: true,
        text: (d, cc, r, x) => `Вы на трибуне, перед вами десять тысяч человек. Охрана кричит в наушник: «Снайпер! Люди из страны ${d.countries[x.land].name}!»`,
        options: (d, cc, r, x) => [
            { label: 'Упасть за трибуну', danger: true, odds: Cr.chance(0.6 + 0.08 * (Ruler.post(r, 'security') || { skill: 1 }).skill + Ruler.insight(r)), hint: 'авторитет −3; провал — смерть', run: ok => {
                if (!ok) { Ruler.die(d, cc, 'bullet'); return 'Выстрел был один.'; }
                Ruler.endPlot(d, r); Ruler.authority(r, -3); return 'Пуля вошла в дерево. Стрелка взяли на лестнице.';
            } },
            { label: 'Продолжать речь стоя', danger: true, odds: Cr.chance(0.34 + 0.08 * (Ruler.post(r, 'security') || { skill: 1 }).skill), hint: 'выживете — легенда: авторитет +25', run: ok => {
                if (!ok) { Ruler.die(d, cc, 'bullet'); return 'Вы не договорили фразу.'; }
                Ruler.endPlot(d, r); Ruler.authority(r, 25); r.health = Math.min(r.health, 60); return 'Рана в плечо. Вы договорили до конца. Об этом будут петь.';
            } },
            { label: 'Уйти до выстрела', hint: 'авторитет −12, но охота продолжится', run: () => { Ruler.authority(r, -12); if (r.plot) r.plot.power = 55; return 'Вас увели под руки. В толпе свистели.'; } },
        ],
    },
    succession: {
        icon: '👑', title: 'Новая власть', forced: true, dark: true, me: true,
        text: (d, cc, r, x) => {
            const old = r.line.at(-1);
            return `${old ? `${old.name}: ${Ruler.DEATHS[old.how]}. ` : ''}${x.kin ? 'Теперь страна ваша.' : 'Прямых наследников у прежнего правителя не осталось, и власть взяли вы.'} Двор склонил головы и ждёт первого указа. ${r.me.name}, что скажете?`;
        },
        options: (d, cc, r, x, p) => [
            { label: 'Траур и единство', hint: 'авторитет +6, лояльность +4%', run: () => { Ruler.authority(r, 6); Ev.loyalty(d, cc, 0.04); return 'Флаги приспущены. Страна замолчала и сплотилась.'; } },
            ...(p ? [{ label: `Возмездие: ${p.name}`, danger: true, hint: 'предатель под стражу, авторитет +10, двор −6', run: () => { Cr.swap(cc, r, p); Ruler.authority(r, 10); Ruler.everyone(r, -6); return 'Первый указ — приказ об аресте. Все поняли, кто теперь здесь главный.'; } }] : []),
            { label: 'Начнём с чистого листа', hint: 'верность двора +12', run: () => { for (const q of Ruler.all(r)) Ruler.loyal(q, 12); return 'Старые обиды забыты. Хотя бы на словах.'; } },
        ],
    },
    // ------------------------------------------------------------- семья
    school: {
        icon: '🎓', title: 'Будущее ребёнка',
        when: (d, cc, r) => { const p = Cr.some(r, r.family.filter(k => k.rel === 'child' && k.age >= 10 && k.age <= 22 && k.skill < 3)); return p && { who: p.id, cost: Cr.cost(d, cc, 0.25) }; },
        text: (d, cc, r, x, p) => `«Ты решаешь за всю страну. Реши и за меня: чему мне учиться?» ${p.name}, ${p.age}, впервые говорит с вами как ${Cr.g(p, 'взрослый', 'взрослая')}.`,
        options: (d, cc, r, x, p) => [
            { label: 'Лучший университет за границей', cost: x.cost, hint: 'способности +1', run: () => { p.skill++; Ruler.loyal(p, 4); return `${p.name} машет с трапа. Вернётся другим человеком.`; } },
            { label: 'Военная академия', hint: 'способности +1, верность −10', run: () => { p.skill++; Ruler.loyal(p, -10); return 'Подъём в шесть утра. Писем домой — одно в месяц.'; } },
            { label: 'Учись рядом со мной', hint: 'верность +14', run: () => { Ruler.loyal(p, 14); return 'Теперь в углу кабинета стоит второй стол, поменьше.'; } },
        ],
    },
    charity: {
        icon: '🏥', title: 'Детская больница',
        when: (d, cc, r) => { const p = Cr.spouse(r); return p && { who: p.id, cost: Cr.cost(d, cc, 0.4) }; },
        text: (d, cc, r, x, p) => `«Я сегодня ${Cr.g(p, 'был', 'была')} в больнице на окраине. Там крыша течёт прямо над кроватками. Мы можем это исправить».`,
        options: (d, cc, r, x, p) => [
            { label: 'Построить новую', cost: x.cost, hint: 'лояльность +3%, авторитет +4, верность +10', run: () => { Ev.loyalty(d, cc, 0.03); Ruler.authority(r, 4); Ruler.loyal(p, 10); return 'Ленточку перерезала девочка из палаты номер три.'; } },
            { label: 'Сейчас не до этого', hint: 'верность −12', run: () => { Ruler.loyal(p, -12); return 'Ужинали молча.'; } },
        ],
    },
    evening: {
        icon: '🕯️', title: 'Пустой стул за ужином',
        when: (d, cc, r) => { const p = Cr.spouse(r); return p && { who: p.id, cost: Cr.cost(d, cc, 0.15) }; },
        text: (d, cc, r, x, p) => `«Дети спрашивают, кто этот человек в телевизоре. Когда ты в последний раз ${Cr.g(r.me, 'ужинал', 'ужинала')} дома?»`,
        options: (d, cc, r, x, p) => [
            { label: 'Всё бросить на выходные', cost: x.cost, hint: 'здоровье +12, семья +9, авторитет −3', run: () => { Ruler.health(r, 12); for (const q of r.family) Ruler.loyal(q, 9); Ruler.authority(r, -3); return 'Два дня без телефона. Мир не рухнул.'; } },
            { label: 'Остаться на вечер', hint: 'здоровье +4, семья +4', run: () => { Ruler.health(r, 4); for (const q of r.family) Ruler.loyal(q, 4); return 'Суп остыл, но смеялись до полуночи.'; } },
            { label: '«Страна важнее»', hint: 'авторитет +3, верность −13', run: () => { Ruler.authority(r, 3); Ruler.loyal(p, -13); return 'Стул так и остался пустым.'; } },
        ],
    },
    scandal: {
        icon: '🚗', title: 'Ночная авария',
        when: (d, cc, r) => { const p = Cr.some(r, Cr.kids(r).filter(k => k.age >= 17 && k.age <= 35)); return p && { who: p.id, cost: Cr.cost(d, cc, 0.25) }; },
        text: (d, cc, r, x, p) => `${p.name} ${Cr.g(p, 'разбил', 'разбила')} спортивную машину о витрину магазина. Никто не пострадал, но видео уже у журналистов.`,
        options: (d, cc, r, x, p) => [
            { label: 'Замять дело', cost: x.cost, odds: 0.55, hint: 'всплывёт — авторитет −12', run: ok => { Ruler.loyal(p, 8); if (!ok) Ruler.authority(r, -12); return ok ? 'Видео исчезло. Магазин получил новую витрину.' : 'Видео всё равно вышло. С подписью «и это пытались скрыть».'; } },
            { label: 'Публично извиниться', hint: 'авторитет +3, верность −8', run: () => { Ruler.authority(r, 3); Ruler.loyal(p, -8); return 'Стояли рядом перед камерами. Извинялись оба.'; } },
            { label: 'Пусть отвечает по закону', hint: 'авторитет +9, верность −22', run: () => { Ruler.authority(r, 9); Ruler.loyal(p, -22); return 'Закон один для всех. Дома теперь очень тихо.'; } },
        ],
    },
    wedding: {
        icon: '💍', title: 'Сваты из-за границы',
        when: (d, cc, r) => { const p = Cr.some(r, r.family.filter(k => k.rel !== 'spouse' && k.age >= 19 && !k.wed && cc !== 'VA')), land = p && Cr.some(r, Cr.peaceful(d, cc)); return p && land && { who: p.id, land, cost: Cr.cost(d, cc, 0.3) }; },
        text: (d, cc, r, x, p) => `Посол страны ${d.countries[x.land].name} кланяется: «Наш правитель, ${Ruler.leader(d, x.land).name}, предлагает породниться. ${p.name} ${Cr.g(p, 'покорил', 'покорила')} всю нашу столицу».`,
        options: (d, cc, r, x, p) => [
            { label: 'Свадьба на всю страну', cost: x.cost, hint: 'отношения +25, авторитет +3', run: () => { p.wed = x.land; Diplomacy.changeRelation(d, cc, x.land, 25); Ruler.authority(r, 3); Ruler.loyal(p, Ruler.rnd(r) < 0.6 ? 8 : -12); return p.loyalty > 45 ? 'Танцевали три дня. Кажется, это и правда любовь.' : `${p.name} улыбается только на фотографиях.`; } },
            { label: `Спросить: ${p.name}`, odds: 0.5, hint: 'согласие — отношения +15, верность +10', run: ok => { Ruler.loyal(p, 10); if (ok) { p.wed = x.land; Diplomacy.changeRelation(d, cc, x.land, 15); return '«Да. Но не ради политики». Тихая свадьба, счастливые глаза.'; } Diplomacy.changeRelation(d, cc, x.land, -4); return '«Нет». Посол уехал ни с чем, зато дома вас обняли.'; } },
            { label: 'Вежливо отказать', hint: 'отношения −8', run: () => { Diplomacy.changeRelation(d, cc, x.land, -8); return 'Посол поклонился ниже, чем нужно. Обиделся.'; } },
        ],
    },
    birth: {
        icon: '👶', title: 'Пополнение в семье',
        when: (d, cc, r) => { const p = Cr.spouse(r), w = p && (p.sex === 'f' ? p : r.me); return p && w.age <= 44 && r.me.age <= 65 && r.family.length < 6 && d.turn - r.since > 6 && Ruler.rnd(r) < 0.5 ? { who: p.id, cost: Cr.cost(d, cc, 0.2), seed: Math.floor(Ruler.rnd(r) * 1e9) } : null; },
        text: (d, cc, r, x, p) => 'Пять утра, телефонный звонок, слёзы и смех в трубке. В семье — новый человек трёх с половиной килограммов весом.',
        options: (d, cc, r, x, p) => {
            const born = () => { const k = Ruler.person(cc, r, { rel: 'child', age: 0, surname: r.me.surname }); k.loyalty = 90; r.family.push(k); Ruler.loyal(p, 10); return k; };
            return [
                { label: 'Праздник на всю страну', cost: x.cost, hint: 'лояльность +3%, авторитет +4', run: () => { const k = born(); Ev.loyalty(d, cc, 0.03); Ruler.authority(r, 4); return `Салют над столицей: ${Cr.g(k, 'родился', 'родилась')} ${k.name}!`; } },
                { label: 'Побыть с семьёй', hint: 'здоровье +8', run: () => { const k = born(); Ruler.health(r, 8); return `${k.name} спит у вас на плече. Министры подождут.`; } },
            ];
        },
    },
    marriage: {
        icon: '💐', title: 'Одиночество во дворце',
        when: (d, cc, r) => { if (cc === 'VA' || Cr.spouse(r) || r.me.age < 20) return null; const land = Cr.some(r, Cr.peaceful(d, cc)); return { cost: Cr.cost(d, cc, 0.3), seed: Math.floor(Ruler.rnd(r) * 1e9), ...(land ? { land } : {}) }; },
        weight: () => 4,
        text: (d, cc, r) => `Министры переглядываются: «${r.me.name}, стране нужна семья во дворце. И наследники». Список кандидатов уже лежит на столе.`,
        options: (d, cc, r, x) => {
            const wed = (from, loyalty) => {
                let n = x.seed >>> 0;
                const face = People.make(from, () => { const [q, v] = People.next(n); n = q; return v; }, { sex: r.me.sex === 'm' ? 'f' : 'm', age: Math.max(20, r.me.age - 3) });
                const p = Object.assign(Ruler.person(cc, r, { rel: 'spouse' }), face, { loyalty });
                r.family.unshift(p);
                return p;
            };
            return [
                ...(x.land ? [{ label: `Союз двух стран: ${d.countries[x.land].name}`, cost: x.cost, hint: 'отношения +25', run: () => { const p = wed(x.land, 55); Diplomacy.changeRelation(d, cc, x.land, 25); return `${p.name} теперь живёт во дворце и учит язык.`; } }] : []),
                { label: 'По любви', hint: 'здоровье +8, верность выше', run: () => { const p = wed(cc, 88); Ruler.health(r, 8); return `Познакомились в книжном магазине. ${p.name} до последнего не ${Cr.g(p, 'верил', 'верила')}, кто вы.`; } },
                { label: 'Не сейчас', hint: 'разговор ещё вернётся', run: () => 'Список убрали в ящик.' },
            ];
        },
    },
    kinsman: {
        icon: '🧬', title: 'Дальняя родня',
        when: (d, cc, r) => (Ruler.heirs(r).length ? null : { seed: d.turn, cost: Cr.cost(d, cc, 0.2) }), weight: () => 6,
        text: () => 'Наследников у вас нет, и об этом знают все. Архивариус нашёл племянника вашей семьи: взрослый, с дипломом, без долгов.',
        options: (d, cc, r, x) => [
            { label: 'Принять в семью и сделать наследником', cost: x.cost, hint: 'в семье появится наследник', run: () => { const p = Ruler.person(cc, r, { rel: 'nephew', age: 22 + Math.floor(Ruler.rnd(r) * 12), surname: r.me.surname }); p.loyalty = 70; r.family.push(p); r.heir = p.id; return `${p.name} ${Cr.g(p, 'растерян и счастлив', 'растеряна и счастлива')}.`; } },
            { label: 'Обойдусь', hint: 'после вас власть возьмёт кто-то из двора', run: () => 'Министры услышали. И каждый подумал о своём.' },
        ],
    },
    kinpost: {
        icon: '🪑', title: '«Дай мне дело»',
        when: (d, cc, r) => { const p = Cr.some(r, Cr.kids(r).filter(k => k.age >= 22)), at = Cr.some(r, r.court); return p && at && { who: p.id, who2: at.id }; },
        text: (d, cc, r, x, p, q) => `«Мне ${p.age}, а я открываю выставки цветов. Отдай мне место, которое занимает ${q.name}. Я ${Cr.g(p, 'справлюсь', 'справлюсь')}».`,
        options: (d, cc, r, x, p, q) => [
            { label: `Назначить вместо: ${q.name}`, hint: `способности ${p.skill} против ${q.skill}; двор −6`, run: () => {
                const post = q.post, heir = r.heir === p.id;
                Ruler.drop(r, q.id);
                const n = Ruler.fill(cc, r, post);
                Object.assign(n, { name: p.name, surname: p.surname, sex: p.sex, age: p.age, look: p.look, tone: p.tone, dark: p.dark, skill: p.skill, temper: p.temper, loyalty: Ruler.clamp(p.loyalty + 15) });
                Ruler.drop(r, p.id);
                Ruler.everyone(r, -6, n);
                Ruler.authority(r, -3);
                return `${p.name} — ${POSTS[post].name.toLowerCase()}. Газеты пишут о семейном подряде.${heir ? ' Права на наследство при этом пришлось передать дальше.' : ''}`;
            } },
            { label: 'Поручить важное дело', influence: 5, hint: 'верность +14, способности могут вырасти', run: () => { Cr.gain(d, cc, -5); Ruler.loyal(p, 14); if (p.skill < 3 && Ruler.rnd(r) < 0.5) { p.skill++; return 'Справляется лучше, чем вы ждали. Способности выросли.'; } return 'Справляется. Не блестяще, но старается.'; } },
            { label: '«Ещё рано»', hint: 'верность −13', run: () => { Ruler.loyal(p, -13); return `«Рано» ${p.name} слышит уже не первый год.`; } },
        ],
    },
    // ------------------------------------------------------------- сам правитель и мир
    doctor: {
        icon: '🩺', title: 'Разговор с врачом',
        when: (d, cc, r) => (r.health < 58 ? { cost: Cr.cost(d, cc, 0.2) } : null), weight: () => 4,
        text: (d, cc, r) => `Врач снимает очки: «Скажу прямо. С таким сердцем, как у вас, люди не управляют странами. Нужна операция. Или хотя бы режим».`,
        options: (d, cc, r, x) => [
            { label: 'Лечь на операцию', cost: x.cost, odds: 0.88, hint: 'здоровье +40; осложнения −20', run: ok => { Ruler.health(r, ok ? 40 : -20); Ruler.authority(r, -2); if (r.health <= 0) { Ruler.die(d, cc, 'illness'); return 'Сердце не выдержало.'; } return ok ? 'Всё прошло отлично. Врач даже улыбнулся.' : 'Осложнения. Вы живы, но встанете не скоро.'; } },
            { label: 'Таблетки и режим', hint: 'здоровье +14', run: () => { Ruler.health(r, 14); return 'Каша по утрам, прогулка вечером. Невыносимо, но помогает.'; } },
            { label: '«Некогда болеть»', hint: 'авторитет +3, здоровье −6', run: () => { Ruler.authority(r, 3); r.health = Math.max(5, r.health - 6); return 'Врач ничего не сказал. Только записал что-то в карту.'; } },
        ],
    },
    crowd: {
        icon: '📢', title: 'Толпа у дворца',
        when: (d, cc, r) => (r.authority < 42 ? { cost: Cr.cost(d, cc, 0.5) } : null), weight: () => 4,
        text: () => 'Под окнами тысячи людей. Барабаны, плакаты с вашим лицом — не самым удачным. Охрана просит не подходить к окнам.',
        options: (d, cc, r, x) => [
            { label: 'Выйти к людям без охраны', odds: Cr.chance(0.5 + (r.me.origin === 'tribune' ? 0.2 : 0) + r.health / 500), hint: 'удастся — авторитет +18; нет −6 и здоровье −15', run: ok => { Ruler.authority(r, ok ? 18 : -6); if (!ok) r.health = Math.max(5, r.health - 15); return ok ? 'Сначала свистели. Потом слушали. Потом жали руку.' : 'Кто-то бросил камень. Он попал.'; } },
            { label: 'Пообещать выплаты', cost: x.cost, hint: 'авторитет +8, лояльность +3%', run: () => { Ruler.authority(r, 8); Ev.loyalty(d, cc, 0.03); return 'К вечеру площадь опустела.'; } },
            { label: 'Разогнать', danger: true, hint: 'авторитет +5, лояльность −6%', run: () => { Ruler.authority(r, 5); Ev.loyalty(d, cc, -0.06); return 'Площадь чистая. Осадок остался.'; } },
        ],
    },
    interview: {
        icon: '🎙️', title: 'Неудобный вопрос',
        when: () => ({}),
        text: (d, cc, r) => `Прямой эфир. Ведущая улыбается: «${r.me.name}, а вы сами жили бы на ту зарплату, которую платите учителям?»`,
        options: (d, cc, r) => [
            { label: 'Ответить честно: нет', hint: 'авторитет +5, двор −3', run: () => { Ruler.authority(r, 5); Ruler.everyone(r, -3); return 'Министры схватились за голову. Зрители — за телефоны, чтобы проголосовать за вас.'; } },
            { label: 'Отшутиться', odds: Cr.chance(0.4 + r.authority / 200), hint: 'удастся — авторитет +7, нет −7', run: ok => { Ruler.authority(r, ok ? 7 : -7); return ok ? 'Шутка стала крылатой.' : 'Шутка стала крылатой. К сожалению.'; } },
            { label: 'Встать и уйти', hint: 'авторитет −4', run: () => { Ruler.authority(r, -4); return 'Камера ещё минуту снимала пустое кресло.'; } },
        ],
    },
    envoy: {
        icon: '🎁', title: 'Щедрый посол',
        when: (d, cc, r) => { const land = Cr.some(r, Cr.peaceful(d, cc)); return land && { land, money: Cr.cost(d, cc, 0.8) }; }, foreign: true,
        text: (d, cc, r, x) => `${Ruler.leader(d, x.land).name}, правитель страны ${d.countries[x.land].name}, прислал чемодан. Внутри ${Ev.money(x.money)} и записка: «Другу. Надеюсь на понимание».`,
        options: (d, cc, r, x) => [
            { label: 'Принять «помощь»', odds: 0.6, hint: `казна +${Ev.money(x.money)}; узнают — авторитет −14`, run: ok => { Cr.pay(d, cc, -x.money); if (!ok) Ruler.authority(r, -14); return ok ? 'Чемодан пуст, казна полнее.' : 'Фото чемодана — на первых полосах.'; } },
            { label: 'Вернуть при всех', hint: 'авторитет +6, отношения −10', run: () => { Ruler.authority(r, 6); Diplomacy.changeRelation(d, cc, x.land, -10); return '«Моя страна не продаётся». Аплодисменты.'; } },
            { label: 'Вернуть тихо', hint: 'отношения +5', run: () => { Diplomacy.changeRelation(d, cc, x.land, 5); return 'Посол понял. И оценил.'; } },
        ],
    },
    hotline: {
        icon: '☎️', title: 'Звонок от врага',
        when: (d, cc, r) => { const land = Cr.some(r, d.enemiesOf(cc).filter(e => d.countries[e].alive && d.countries[e].playable && !d.isHuman(e))); return land && { land }; }, foreign: true, weight: () => 2,
        text: (d, cc, r, x) => `Красный телефон. ${d.countries[x.land].name}, на линии ${Ruler.leader(d, x.land).name}: «Наши солдаты гибнут, а мы с вами ни разу не говорили. Поговорим?»`,
        options: (d, cc, r, x) => [
            { label: 'Выслушать', hint: 'отношения +12, авторитет −3', run: () => { Diplomacy.changeRelation(d, cc, x.land, 12); Ruler.authority(r, -3); return 'Говорили сорок минут. Мир не подписали, но он стал ближе.'; } },
            { label: 'Записать и опубликовать', hint: 'влияние +7, отношения −15', run: () => { Cr.gain(d, cc, 7); Diplomacy.changeRelation(d, cc, x.land, -15); return 'Запись слушает весь мир.'; } },
            { label: 'Бросить трубку', hint: 'авторитет +5, отношения −5', run: () => { Ruler.authority(r, 5); Diplomacy.changeRelation(d, cc, x.land, -5); return 'Гудки. Адъютант едва заметно кивнул.'; } },
        ],
    },
    widow: {
        icon: '🕊️', title: 'Вдова солдата',
        when: (d, cc) => (d.enemiesOf(cc).length ? { cost: Cr.cost(d, cc, 0.25), seed: d.turn } : null), stranger: 'f', weight: () => 2,
        text: () => '«Мне ничего не нужно. Я только хочу, чтобы вы на него посмотрели». Она кладёт на стол фотографию молодого человека в форме.',
        options: (d, cc, r, x) => [
            { label: 'Пенсии семьям погибших', cost: x.cost, hint: 'лояльность +3%, авторитет +5', run: () => { Ev.loyalty(d, cc, 0.03); Ruler.authority(r, 5); return 'Закон приняли за день. Фотография осталась у вас на столе.'; } },
            { label: 'Обнять и молчать', hint: 'авторитет +2, здоровье −4', run: () => { Ruler.authority(r, 2); r.health = Math.max(5, r.health - 4); return 'В ту ночь вы не спали.'; } },
        ],
    },
    friend: {
        icon: '🤝', title: 'Старый друг',
        when: (d, cc, r) => ({ cost: Cr.cost(d, cc, 0.12), seed: d.turn }), stranger: 'm',
        text: (d, cc, r) => `Вы вместе росли. Он единственный говорит вам «ты». «Хочешь правду о своих людях? За ужин расскажу. Только не обижайся».`,
        options: (d, cc, r, x) => [
            { label: 'Позвать на ужин', cost: x.cost, hint: 'узнаете, кто вас не любит', run: () => {
                const p = Ruler.all(r).filter(q => q.age >= 16).sort((a, b) => a.loyalty - b.loyalty)[0];
                Ruler.health(r, 3);
                if (!p) return 'Вспоминали школу. Стало легче.';
                p.seen = d.turn;
                const m = Ruler.mood(p.loyalty);
                return p.loyalty >= 60 ? 'Как ни странно, рядом с тобой хорошие люди. Береги их.' : `«${p.name} за глаза говорит о тебе такое…» На самом деле ${Cr.g(p, m[0], m[1])}.`;
            } },
            { label: 'Обнять, но сослаться на дела', hint: 'ничего не изменится', run: () => 'Он понимающе кивнул. Как кивают чиновнику.' },
        ],
    },
    statue: {
        icon: '🗿', title: 'Памятник при жизни',
        when: (d, cc, r) => (r.authority > 55 ? { cost: Cr.cost(d, cc, 0.3), seed: d.turn } : null), stranger: 'm',
        text: () => 'Скульптор снимает ткань с макета: вы, двенадцать метров, бронза. «Народ просит!» Народ, если честно, не просил.',
        options: (d, cc, r, x) => [
            { label: 'Ставьте', cost: x.cost, odds: 0.45, hint: 'понравится — авторитет +12, нет −10', run: ok => { Ruler.authority(r, ok ? 12 : -10); return ok ? 'У памятника назначают свидания.' : 'Голуби оценили первыми.'; } },
            { label: 'Лучше поставьте солдату', hint: 'авторитет +4', run: () => { Ruler.authority(r, 4); return 'К подножию каждое утро приносят цветы.'; } },
        ],
    },
    dog: {
        icon: '🐕', title: 'Щенок в корзине',
        when: (d, cc, r) => { const land = !r.dog && Cr.some(r, Cr.peaceful(d, cc)); return land && { land }; }, foreign: true,
        text: (d, cc, r, x) => `Подарок от страны ${d.countries[x.land].name}: корзина, а в ней — щенок. Он уже съел дипломатическую ноту.`,
        options: (d, cc, r, x) => [
            { label: 'Оставить во дворце', hint: 'здоровье +10, отношения +8', run: () => { r.dog = true; Ruler.health(r, 10); Diplomacy.changeRelation(d, cc, x.land, 8); return 'Теперь на совещаниях кто-то спит под столом. Кроме министров.'; } },
            { label: 'Отдать в приют', hint: 'отношения −6', run: () => { Diplomacy.changeRelation(d, cc, x.land, -6); return 'Детям в приюте он нужнее. Посол иного мнения.'; } },
        ],
    },
};

class Court {
    static ready(d, cc) {
        const r = Ruler.of(d, cc), seat = d.seatOf(cc);
        return r && seat && d.countries[cc].alive && d.regionsByCountry[cc].length ? { r, seat } : null;
    }

    // Ход сменился: кто сегодня в приёмной.
    static roll(d, events) {
        if (d.gameOver || d.turn < COURT.FIRST_TURN) return;
        for (const cc of d.humans) {
            const at = Court.ready(d, cc);
            if (!at) continue;
            const { r, seat } = at;
            if (seat.decisions.some(x => x.type === 'court')) continue;
            const urgent = SCENES.showdown.when(d, cc, r);
            if (urgent) { Court.push(r, seat, cc, 'showdown', urgent); continue; }
            if (seat.decisions.some(x => x.type === 'event') || Ruler.rnd(r) > COURT.CHANCE) continue;
            // мешок сцен: важные лежат в нём несколько раз, недавние — ни разу
            const bag = Object.keys(SCENES).filter(k => !SCENES[k].forced && !r.recent.includes(k)).flatMap(k => Array(SCENES[k].weight ? SCENES[k].weight(d, r) : 1).fill(k));
            while (bag.length) {
                const key = bag.splice(Math.floor(Ruler.rnd(r) * bag.length), 1)[0];
                const ctx = SCENES[key].when(d, cc, r);
                if (ctx) { Court.push(r, seat, cc, key, ctx); break; }
            }
        }
    }

    static push(r, seat, cc, scene, ctx) {
        seat.decisions.push({ type: 'court', from: cc, scene, ctx });
        r.recent.push(scene);
        if (r.recent.length > COURT.MEMORY) r.recent.shift();
    }

    // Люди сцены ещё рядом? За ход их могли уволить или арестовать.
    static people(d, x) {
        const r = Ruler.of(d, x.from);
        if (!r) return null;
        const a = x.ctx.who === undefined ? null : Ruler.find(r, x.ctx.who), b = x.ctx.who2 === undefined ? null : Ruler.find(r, x.ctx.who2);
        return { r, a, b };
    }

    static stale(d, x) {
        const s = SCENES[x.scene], at = Court.people(d, x);
        if (!s || !at || !d.countries[x.from].alive) return true;
        if (s.forced) return x.scene === 'showdown' ? !at.r.plot || !at.a : x.scene !== 'succession' && !at.r.plot;
        if (x.ctx.land && !d.countries[x.ctx.land].alive) return true;
        return (x.ctx.who !== undefined && !at.a) || (x.ctx.who2 !== undefined && !at.b);
    }

    static options(d, x) {
        const { r, a, b } = Court.people(d, x), c = d.countries[x.from];
        return SCENES[x.scene].options(d, x.from, r, x.ctx, a, b).map(o => ({ ...o, blocked: o.cost && c.money < o.cost ? 'не хватает денег' : o.influence && c.influence < o.influence ? 'не хватает влияния' : '' }));
    }

    // Всё, что нужно окну: лицо, слова и варианты.
    static describe(d, x) {
        const s = SCENES[x.scene], { r, a, b } = Court.people(d, x);
        let face, role, name, sub, mood = 0.3;
        if (s.me) { face = r.me; role = 'ruler'; name = r.me.name; sub = 'Правитель'; mood = -0.1; }
        else if (s.foreign || x.scene === 'sniper') { face = Ruler.leader(d, x.ctx.land); role = 'leader'; name = face.name; sub = `Правитель · ${d.countries[x.ctx.land].name}`; mood = d.isAtWar(x.from, x.ctx.land) ? -0.6 : 0.6; }
        else if (s.stranger) {
            let n = (People.hash(x.scene + x.from) + x.ctx.seed) >>> 0;
            face = People.make(x.from, () => { const [q, v] = People.next(n); n = q; return v; }, { sex: s.stranger, age: x.scene === 'friend' ? r.me.age : 45 });
            role = 'none'; name = face.name; sub = { widow: 'Вдова солдата', friend: 'Друг детства', statue: 'Скульптор' }[x.scene]; mood = x.scene === 'widow' ? -0.1 : 0.8;
        } else if (a) { face = a; role = a.post || 'family'; name = a.name; sub = Ruler.role(a); mood = s.dark || x.scene === 'showdown' ? -1 : Ruler.mood(Ruler.shown(r, a, d.turn))[2]; }
        else { face = r.me; role = 'ruler'; name = r.me.name; sub = 'Вы'; mood = r.health < 40 || r.authority < 35 ? -0.4 : 0.2; }
        const options = Court.options(d, x).map(o => {
            const price = [o.cost ? `−${Ev.money(o.cost)}` : '', o.influence ? `−${o.influence} влияния` : ''].filter(Boolean).join(', ');
            return { label: o.label, danger: !!o.danger, blocked: !!o.blocked, hint: [o.blocked, price, o.odds ? `шанс ${Math.round(o.odds * 100)}%` : '', o.hint].filter(Boolean).join(' · ') };
        });
        return { icon: s.icon, title: s.title, dark: !!s.dark, text: s.text(d, x.from, r, x.ctx, a, b), person: { face, role, name, sub, mood }, options };
    }

    // choice — номер варианта; true/false — первый и последний (ответ «по умолчанию»).
    static apply(d, x, choice) {
        const { r } = Court.people(d, x), options = Court.options(d, x);
        let o = choice === true ? options.find(q => !q.blocked) : choice === false ? options.at(-1) : options[choice];
        if (!o || o.blocked) return null;
        if (o.cost) d.countries[x.from].money -= o.cost;
        const ok = o.odds ? Ruler.rnd(r) < o.odds : true;
        const text = o.run(ok);
        if (SCENES[x.scene].done) SCENES[x.scene].done(r);
        return { text, good: o.odds ? ok : null };
    }

    static validDecision(x) {
        if (!Object.hasOwn(SCENES, x.scene) || !x.ctx || typeof x.ctx !== 'object') return false;
        return Object.entries(x.ctx).every(([k, v]) => (k === 'land' ? !!CountriesDB[v] : ['who', 'who2', 'cost', 'money', 'seed', 'how', 'kin'].includes(k) && Number.isFinite(v)))
            && (!['sniper'].includes(x.scene) || !!x.ctx.land);
    }
}

if (typeof module !== 'undefined' && module.exports) module.exports = { Court, SCENES, COURT };
