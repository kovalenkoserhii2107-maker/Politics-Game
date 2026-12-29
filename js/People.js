// =====================================================================
// ЛЮДИ: имена и портреты
//
// Имена подбираются по стране, все люди вымышленные. Портрет рисуется
// кодом (SVG) по числу look: одно и то же число — одно и то же лицо, в
// сохранении картинок нет. Настроение, возраст и должность меняют лицо и
// одежду.
// =====================================================================
const PEOPLE = {
    // группа: страны, тона кожи (номера в Portrait.SKIN), имена, фамилии
    ukrainian: { cc: 'UA', tone: [0, 1], m: 'Остап Тарас Богдан Орест Назар Данило Левко Марко', f: 'Оксана Леся Соломия Дарина Ярина Мирослава Зоряна Злата', s: 'Коваль Бондар Мельник Журавель Гайдук Лелека Чумак Верба Криница Стельмах' },
    russian: { cc: 'RU BY', tone: [0, 1], m: 'Глеб Тимофей Игнат Матвей Степан Родион Фёдор Захар', f: 'Варвара Агата Дарья Полина Ульяна Василиса Таисия Марфа', s: 'Ветров Громов Лесков Рябинин Снегирёв Полозов Северин Зимин Ольхин Берестов' },
    slavic: { cc: 'PL CZ SK SI HR RS BA ME MK BG', tone: [0, 1], m: 'Марек Томаш Любомир Стоян Драган Милан Радек Яцек', f: 'Милена Весна Ивана Зузана Ядвига Любица Радка Дана', s: 'Новак Ковач Горак Ясень Вранич Полак Зеленка Маркович Дворжак Липа' },
    germanic: { cc: 'DE AT CH LI LU NL BE', tone: [0, 1], m: 'Лукас Отто Феликс Маттиас Йонас Клаус Эмиль Хендрик', f: 'Клара Хельга Грета Инга Лотта Марта Анника Эльза', s: 'Вебер Рихтер Бергман Фогель Хартман Линдер Кляйн Зоммер Ван-Дейк Штерн' },
    nordic: { cc: 'SE NO DK IS FI EE LV LT GL', tone: [0, 1], m: 'Эрик Ларс Бьорн Аксель Юхан Микко Андрис Томас', f: 'Астрид Ингрид Сигрид Фрейя Хельми Лийза Рута Майя', s: 'Линдберг Хансен Экстрём Нюстрём Бергстрём Саар Озолс Далин Вирта Нордин' },
    english: { cc: 'US GB CA AU NZ IE FK', tone: [0, 1, 2, 4], m: 'Генри Оливер Джек Уильям Говард Чарли Эдвард Дункан', f: 'Эмили Шарлотта Грейс Виктория Хелен Оливия Рут Элис', s: 'Харпер Картер Уэллс Фостер Бейкер Хейз Митчелл Стоун Паркер Грант' },
    caribbean: { cc: 'JM TT BS GY BZ SR', tone: [3, 4, 5], m: 'Маркус Уинстон Деррик Кертис Леон Эррол', f: 'Мелисса Дениз Глория Шерон Кэрол Наоми', s: 'Кэмпбелл Гордон Рид Бейли Фрэнсис Чемберс Стюарт Бланш' },
    french: { cc: 'FR MC NC', tone: [0, 1, 2], m: 'Жюльен Анри Люсьен Оливье Филипп Паскаль Реми Тьерри', f: 'Камилла Элоиза Жюли Софи Марго Адель Колетт Жанна', s: 'Леруа Моро Дюпон Фурнье Лоран Бланшар Марешаль Клеман Русо Готье' },
    italian: { cc: 'IT SM VA', tone: [1, 2], m: 'Марко Лоренцо Альдо Пьетро Витторио Дарио Энцо Лука', f: 'Бьянка Кьяра Паола Ренета Франческа Лючия Сильвия Донателла', s: 'Росси Конти Риччи Моретти Галло Феррара Монти Сарто Вентури Лонго' },
    spanish: { cc: 'ES AD PT BR AR BO CL CO CR CU DO EC GT HN MX NI PA PE PY SV UY VE PR', tone: [1, 2, 3], m: 'Диего Рафаэль Хавьер Матео Пабло Андрес Эмилио Рамон', f: 'Лусия Кармен Изабель Валерия Пилар Мариана Хуана Соледад', s: 'Гарсия Ортега Вега Морено Рохас Сантос Кастильо Ривера Мендоса Соуза' },
    greek: { cc: 'GR CY', tone: [1, 2], m: 'Никос Яннис Костас Ставрос Димитрис Леонидас', f: 'Элени Мария София Ирини Деспина Ариадна', s: 'Маркидис Ставру Николаидис Папас Лукас Вассо Андреу Галанис' },
    romanian: { cc: 'RO MD', tone: [0, 1], m: 'Мирча Раду Ион Штефан Виорел Андрей', f: 'Илинка Мариоара Анка Дойна Сорина Рада', s: 'Попа Мунтяну Русу Чобану Лупу Морару Стан Кодряну' },
    hungarian: { cc: 'HU', tone: [0, 1], m: 'Иштван Бела Ласло Дьюла Золтан Габор', f: 'Илона Эржебет Каталин Жужа Агнеш Магда', s: 'Ковач Сабо Тот Фаркаш Молнар Балог Лакатош' },
    albanian: { cc: 'AL XK', tone: [1, 2], m: 'Арбен Илир Агим Дритан Генти', f: 'Мира Альбана Дрита Эльвана Теута', s: 'Хоти Леши Кола Дервиши Марку Гьони' },
    caucasian: { cc: 'GE AM', tone: [1, 2], m: 'Георгий Давид Леван Арам Тигран Ираклий', f: 'Нино Тамара Мариам Ануш Лусине Кетеван', s: 'Беридзе Маисурадзе Саркисян Петросян Гелашвили Арутюнян Долидзе' },
    turkic: { cc: 'TR AZ KZ KG UZ TM TJ', tone: [1, 2], m: 'Эмре Тимур Арман Бахтияр Мурат Санжар Фарид Керем', f: 'Айгуль Лейла Динара Эмине Зарина Севда Гульнара Алия', s: 'Йылдыз Демир Сафар Алтай Каплан Аслан Беков Тургут Хасан Чинар' },
    mongol: { cc: 'MN BT', black: true, tone: [1, 2], m: 'Батбаяр Ганзориг Тэмуулэн Дорж Сухэ', f: 'Оюун Сарнай Цэцэг Алтан Номин', s: 'Ганболд Дорж Энхбат Тумэн Баяр' },
    persian: { cc: 'IR AF', tone: [1, 2], m: 'Дариуш Навид Камран Фархад Бехзад', f: 'Ширин Парвин Насрин Лале Ясмин', s: 'Сохраби Рустами Карими Нури Фарахани Парса' },
    arabic: { cc: 'AE BH DZ EG IQ JO KW LB LY MA MR OM QA SA SD SY TN YE DJ SO PS EH', tone: [2, 3], m: 'Карим Омар Халид Юсуф Самир Рашид Тарик Фарук', f: 'Амира Лейла Надия Салма Ясмин Рания Фатима Захра', s: 'Хаддад Мансур Наджар Саид Харун Рахман Касем Тахир Азиз Самави' },
    israeli: { cc: 'IL', tone: [1, 2], m: 'Ноам Давид Эйтан Йонатан Амир', f: 'Ноа Тамар Шира Яэль Михаль', s: 'Леви Коэн Мизрахи Бар Шалев Голан' },
    indian: { cc: 'IN BD LK NP PK', tone: [2, 3, 4], m: 'Арджун Раджив Викрам Санджай Рохан Имран', f: 'Прия Анита Лакшми Мира Индира Наргис', s: 'Шарма Патель Сингх Дас Хан Рао Перера Чаудхари' },
    chinese: { cc: 'CN TW HK MO', black: true, family: true, tone: [0, 1], m: 'Вэй Цзюнь Минь Хао Лун Бо', f: 'Мэй Лань Сюэ Юнь Цин Хуа', s: 'Чэнь Чжан Лю Ван Чжао Сунь У Линь' },
    japanese: { cc: 'JP', black: true, tone: [0, 1], m: 'Хироши Кэндзи Такеши Акира Макото Рё', f: 'Юки Сакура Аяко Нацуми Харука Эми', s: 'Танака Мори Ямада Фудзита Накамура Аоки Кондо' },
    korean: { cc: 'KR KP', black: true, family: true, tone: [0, 1], m: 'Джихун Минхо Сонмин Тэян Донхён', f: 'Суджин Минджи Хаын Юна Соён', s: 'Пак Чхве Чон Кан Юн Лим Хан' },
    southeast: { cc: 'VN KH LA TH MM PH ID MY BN TL', black: true, tone: [1, 2, 3], m: 'Нгок Сомчай Бима Ренато Аунг Дара', f: 'Лань Мали Сити Мария Чанта Интан', s: 'Нгуен Сантосо Рейес Вонг Маунг Сок Чан Путра' },
    pacific: { cc: 'PG FJ SB VU', tone: [4, 5], m: 'Сами Джоне Питер Мануа Тевита', f: 'Мере Ана Лита Селина Роуз', s: 'Вакату Наливу Тора Малака Канава' },
    african: { cc: '', tone: [4, 5], m: 'Кваме Абель Джозеф Амаду Чиди Самуэль Мусса Тендаи', f: 'Амина Грейс Ама Зола Нкечи Мариам Тандиве Аиша', s: 'Мбеки Окоро Диалло Мвале Асанте Траоре Нкоси Камара Банда Тессема' },
};

class People {
    static group(cc) {
        if (!People.index) {
            People.index = {};
            for (const [key, g] of Object.entries(PEOPLE)) for (const x of g.cc.split(' ')) if (x) People.index[x] = key;
        }
        return PEOPLE[People.index[cc] || 'african'];
    }

    static hash(text) {
        let h = 2166136261;
        for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
        return h >>> 0;
    }

    // Свой датчик случайности: число s → следующее число и доля 0…1.
    static next(s) {
        s = (s + 0x6D2B79F5) >>> 0;
        let t = Math.imul(s ^ (s >>> 15), 1 | s);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return [s, ((t ^ (t >>> 14)) >>> 0) / 4294967296];
    }

    static female(surname) {
        if (/(ов|ев|ёв|ин)$/.test(surname)) return surname + 'а';
        if (/ский$/.test(surname)) return surname.replace(/ский$/, 'ская');
        return surname;
    }

    // Новый человек. rnd() — датчик 0…1; surname — фамилия семьи.
    static make(cc, rnd, { sex, age, surname } = {}) {
        const g = People.group(cc), pick = list => list[Math.floor(rnd() * list.length)];
        sex = sex || (rnd() < 0.5 ? 'm' : 'f');
        const first = pick(g[sex].split(' '));
        const base = surname || pick(g.s.split(' '));
        const last = sex === 'f' && (g === PEOPLE.russian) ? People.female(base) : base;
        return {
            name: g.family ? `${last} ${first}` : `${first} ${last}`,
            surname: base, sex, age: age || 32 + Math.floor(rnd() * 34),
            look: Math.floor(rnd() * 1e9), tone: pick(g.tone), dark: g.black ? 1 : 0,
        };
    }
}

// =====================================================================
// Портрет 100×100
// =====================================================================
class Portrait {
    static SKIN = [['#f6d3bb', '#e2ab8c'], ['#ecc09d', '#d0966e'], ['#d9a47a', '#b67d52'], ['#b97f55', '#935c36'], ['#8f5b3a', '#6b3f25'], ['#6a4129', '#4a2a19']];
    static HAIR = ['#1c1714', '#3a261a', '#5d3a22', '#8a5a2e', '#c9954c', '#a4442a'];
    static ROLES = {     // фон, одежда, вид
        ruler: ['#7a1f1a', '#1c2433', 'sash'], war: ['#33402c', '#4a5638', 'uniform'], finance: ['#1f3a3a', '#26303d', 'suit'],
        security: ['#24262e', '#15171c', 'coat'], foreign: ['#26375c', '#34406b', 'suit'], family: ['#4c2f4a', '#7a4a63', 'soft'],
        leader: ['#2c3038', '#232936', 'suit'], none: ['#2c3038', '#3b414b', 'soft'],
    };

    // person: { look, tone, sex, age }, mood: −1 злой … 1 довольный
    static svg(person, { role = 'none', mood = 0.3, size = 56, color = '' } = {}) {
        let s = person.look >>> 0;
        const rnd = () => { const [n, v] = People.next(s); s = n; return v; };
        const int = n => Math.floor(rnd() * n);
        const { sex, age } = person, f = sex === 'f', kid = age < 15, old = age >= 58;
        const [skin, shade] = Portrait.SKIN[person.tone] || Portrait.SKIN[1];
        const [bg, cloth, wear] = Portrait.ROLES[role] || Portrait.ROLES.none;
        const dark = person.tone >= 3;
        const natural = Portrait.HAIR[int(person.dark ? 2 : dark || person.tone === 2 ? 3 : 6)];
        const grey = age >= 66 ? '#d9d9d6' : age >= 56 ? '#9b9a98' : age >= 48 && rnd() < 0.4 ? '#77716c' : natural;
        const hair = grey, brow = old ? '#8b8782' : natural;
        const w = 20 + int(4) + (f ? -1.5 : 0.5), jaw = f ? 9 + int(3) : 12 + int(5), top = 26, chin = kid ? 68 : 71 + int(3);
        const L = 50 - w, R = 50 + w, eyeY = kid ? 51 : 48, gap = 9 + int(2);
        const head = `M${L} 44C${L} ${top - 2} ${R} ${top - 2} ${R} 44C${R} 57 ${50 + jaw + 3} ${chin - 5} ${50 + jaw * 0.6} ${chin - 1}Q50 ${chin + 3} ${50 - jaw * 0.6} ${chin - 1}C${50 - jaw - 3} ${chin - 5} ${L} 57 ${L} 44Z`;
        const p = (d, fill, extra = '') => `<path d="${d}" fill="${fill}" ${extra}/>`;
        const line = (d, c, width, extra = '') => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" ${extra}/>`;
        let out = `<rect width="100" height="100" fill="${color || bg}"/><circle cx="50" cy="42" r="40" fill="#fff" opacity=".07"/>`;

        const style = int(6);
        // --- волосы сзади
        if (f && !kid) {
            if (style === 0 || style === 4) out += p(`M${L - 6} 44C${L - 8} 14 ${R + 8} 14 ${R + 6} 44L${R + 8} 82Q50 90 ${L - 8} 82Z`, hair);
            else if (style === 1) out += p(`M${L - 5} 44C${L - 7} 16 ${R + 7} 16 ${R + 5} 44L${R + 4} 66Q50 72 ${L - 4} 66Z`, hair);
            else if (style === 2) out += `<circle cx="50" cy="16" r="10" fill="${hair}"/>`;
            else if (style === 3) out += p(`M${R - 4} 28C${R + 20} 26 ${R + 16} 62 ${R + 6} 74C${R + 8} 56 ${R + 4} 44 ${R - 6} 40Z`, hair);
            else out += [[-1, 40], [1, 40], [-1, 54], [1, 54], [-1, 27], [1, 27]].map(([k, y]) => `<circle cx="${50 + k * (w + 1)}" cy="${y}" r="10" fill="${hair}"/>`).join('');
        } else if (f) out += `<circle cx="${L - 5}" cy="48" r="8" fill="${hair}"/><circle cx="${R + 5}" cy="48" r="8" fill="${hair}"/>`;

        // --- плечи и одежда
        const neck = f ? 7 : 9;
        const shoulders = `M${kid ? 18 : f ? 12 : 6} 104C${kid ? 20 : f ? 14 : 8} 86 ${50 - neck - 8} 84 ${50 - neck} 78L${50 + neck} 78C${50 + neck + 8} 84 ${kid ? 80 : f ? 86 : 92} 86 ${kid ? 82 : f ? 88 : 94} 104Z`;
        out += p(`M${50 - neck} 62L${50 - neck} 82Q50 92 ${50 + neck} 82L${50 + neck} 62Z`, shade);
        out += p(shoulders, cloth);
        if (wear === 'soft') out += p(`M${50 - neck - 3} 80Q50 ${f ? 100 : 90} ${50 + neck + 3} 80L${50 + neck} 76Q50 88 ${50 - neck} 76Z`, f ? shade : '#fff', f ? '' : 'opacity=".25"');
        else {
            out += p(`M${50 - neck - 1} 79L50 98L${50 + neck + 1} 79L${50 + neck} 76Q50 84 ${50 - neck} 76Z`, wear === 'coat' ? '#2b2e36' : '#eef0f3');
            const tie = ['#a3352b', '#29507a', '#6b5a26', '#3d6b4f'][int(4)];
            if (wear !== 'coat' && !f) out += p('M47 84L53 84L51.5 88L54 104L46 104L48.5 88Z', wear === 'uniform' ? '#2c3420' : tie);
            out += line(`M${50 - neck - 2} 79L48 101M${50 + neck + 2} 79L52 101`, 'rgba(0,0,0,.35)', 2.4);
        }
        if (wear === 'uniform') out += `<rect x="12" y="84" width="18" height="6" rx="2" fill="#c9a13b" transform="rotate(-14 21 87)"/><rect x="70" y="84" width="18" height="6" rx="2" fill="#c9a13b" transform="rotate(14 79 87)"/><circle cx="70" cy="97" r="2.4" fill="#ffcf6b"/><circle cx="76" cy="97" r="2.4" fill="#d9574b"/>`;
        if (wear === 'sash') out += p('M20 86L30 83L70 104L52 104Z', '#c9a13b') + p('M23 85L27 84L64 104L57 104Z', '#a3352b');

        // --- голова
        out += `<ellipse cx="${L + 0.5}" cy="50" rx="3.6" ry="5.6" fill="${shade}"/><ellipse cx="${R - 0.5}" cy="50" rx="3.6" ry="5.6" fill="${shade}"/>`;
        out += p(head, skin);
        out += p(`M50 ${top}C${R + 1} ${top - 2} ${R} 40 ${R} 44C${R} 57 ${50 + jaw + 3} ${chin - 5} ${50 + jaw * 0.6} ${chin - 1}Q56 62 57 46Q58 34 50 ${top}Z`, shade, 'opacity=".22"');
        if (f && age < 60) out += `<circle cx="${50 - gap - 2}" cy="58" r="4" fill="#e0705f" opacity=".22"/><circle cx="${50 + gap + 2}" cy="58" r="4" fill="#e0705f" opacity=".22"/>`;
        // щетина и борода
        const beard = f || age < 24 ? 0 : [0, 0, 0, 1, 2, 3, 4][int(7)];
        if (beard === 1 || beard === 2) out += p(`M${L + 0.5} 50C${L + 1} 60 ${50 - jaw - 3} ${chin - 4} ${50 - jaw * 0.6} ${chin}Q50 ${chin + (beard === 2 ? 12 : 5)} ${50 + jaw * 0.6} ${chin}C${50 + jaw + 3} ${chin - 4} ${R - 1} 60 ${R - 0.5} 50Q${R - 5} 59 58 58.5Q50 55.5 42 58.5Q${L + 5} 59 ${L + 0.5} 50Z`, hair);
        if (beard === 4) out += p(`M44 ${chin - 7}Q50 ${chin - 9} 56 ${chin - 7}Q55 ${chin + 5} 50 ${chin + 6}Q45 ${chin + 5} 44 ${chin - 7}Z`, hair);

        // --- глаза, брови, нос, рот
        const eye = ['#4a3222', '#4a3222', '#3c6a8a', '#4f7050'][int(dark ? 2 : 4)], er = kid ? 3.4 : f ? 3 : 2.7;
        const sad = mood > -0.2 && mood < -0.05;      // печаль: брови домиком
        const tilt = sad ? -2.4 : mood < -0.2 ? 2.4 : mood > 0.5 ? -0.8 : 0.3, by = eyeY - (kid ? 7.5 : 6.6) - (mood > 0.5 ? 1 : 0);
        for (const k of [-1, 1]) {
            const x = 50 + k * gap;
            out += `<ellipse cx="${x}" cy="${eyeY}" rx="4.6" ry="${er}" fill="#fff"/><circle cx="${x}" cy="${eyeY + 0.2}" r="${er * 0.8}" fill="${eye}"/><circle cx="${x}" cy="${eyeY + 0.2}" r="${er * 0.4}" fill="#111"/><circle cx="${x + 0.9}" cy="${eyeY - 0.8}" r=".8" fill="#fff"/>`;
            out += line(`M${x - 4.8} ${eyeY - er * 0.55}Q${x} ${eyeY - er - 1.1} ${x + 4.8} ${eyeY - er * 0.55}`, f ? '#2a1d18' : shade, f ? 1.5 : 1.1);
            out += line(`M${x - k * 5} ${by + tilt}Q${x} ${by - 1.8} ${x + k * 5.4} ${by + (mood < -0.2 ? -1 : 0.8)}`, brow, f ? 1.5 : 2.4);
            if (old) out += line(`M${x - 3.5} ${eyeY + 5}Q${x} ${eyeY + 6.6} ${x + 3.5} ${eyeY + 5}`, shade, 0.9, 'opacity=".8"');
        }
        out += line(`M50.5 ${eyeY + 2}L${52.6 + int(2) * 0.6} ${eyeY + 9.5}Q50 ${eyeY + 11} 48 ${eyeY + 9.6}`, shade, 1.5);
        const my = chin - 9.5, curve = sad ? -2.6 : Math.max(-1, Math.min(1, mood)) * 4;
        out += line(`M${50 - 6} ${my - curve * 0.35}Q50 ${my + curve} ${50 + 6} ${my - curve * 0.35}`, f && !kid ? '#b2453f' : '#7d3f35', f && !kid ? 2.4 : 1.8);
        if (beard === 2 || beard === 3) out += p(`M42 ${my - 2}Q46 ${my - 6} 50 ${my - 4}Q54 ${my - 6} 58 ${my - 2}Q54 ${my - 1.6} 50 ${my - 2.4}Q46 ${my - 1.6} 42 ${my - 2}Z`, hair);
        if (old) out += line(`M${50 - 9} ${my - 7}Q${50 - 11} ${my - 3} ${50 - 9.5} ${my}M${50 + 9} ${my - 7}Q${50 + 11} ${my - 3} ${50 + 9.5} ${my}M42 35Q50 33.6 58 35`, shade, 1);

        // --- волосы спереди
        const cap = `M${L - 1} 46C${L - 5} 12 ${R + 5} 12 ${R + 1} 46`;
        if (f && !kid) {
            out += style === 0 ? p(`${cap}C${R} 34 56 30 50 24C44 30 ${L} 34 ${L - 1} 46Z`, hair)
                : style === 1 ? p(`${cap}C${R} 38 ${R - 2} 35 ${R - 4} 34Q50 40 ${L + 3} 35C${L + 1} 38 ${L} 40 ${L - 1} 46Z`, hair)
                : style === 5 ? p(`${cap}Q${R - 1} 36 ${R - 7} 33Q62 36 57 31Q50 36 43 31Q37 36 ${L + 6} 33Q${L} 36 ${L - 1} 46Z`, hair)
                : p(`${cap}C${R} 36 ${R - 6} 30 42 27C38 33 ${L} 34 ${L - 1} 46Z`, hair);
            if (rnd() < 0.6) out += `<circle cx="${L}" cy="58" r="1.7" fill="#ffcf6b"/><circle cx="${R}" cy="58" r="1.7" fill="#ffcf6b"/>`;
        } else if (style === 0 && !kid && age > 38) out += line(`M${L} 46Q${L - 1.5} 40 ${L + 1} 36M${R} 46Q${R + 1.5} 40 ${R - 1} 36`, hair, 3.4);       // лысый
        else if (style === 1 && !kid && age > 34) out += p(`M${L - 1} 48C${L - 4} 20 38 20 42 21C36 26 ${L + 5} 32 ${L + 3} 42ZM${R + 1} 48C${R + 4} 20 62 20 58 21C64 26 ${R - 5} 32 ${R - 3} 42Z`, hair);
        else if (style === 2) out += [0, 1, 2, 3, 4, 5].map(i => `<circle cx="${L + 1 + i * (2 * w - 2) / 5}" cy="${[33, 25, 21, 21, 25, 33][i]}" r="8.4" fill="${hair}"/>`).join('');
        else if (style === 3) out += p(`${cap}Q${R} 36 ${R - 4} 33L${R - 7} 36L60 30L54 35L47 29L41 35L${L + 7} 31L${L + 3} 36Q${L} 38 ${L - 1} 46Z`, hair);
        else out += p(`${cap}C${R} 37 ${R - 3} 33 ${R - 5} 32C60 33 44 32 38 26C38 32 ${L + 2} 33 ${L - 1} 46Z`, hair);

        if (role === 'war') out += p(`M${L - 5} 32Q50 22 ${R + 5} 32L${R + 8} 20Q50 4 ${L - 8} 20Z`, cloth) + p(`M${L - 3} 33Q50 24 ${R + 3} 33Q50 38 ${L - 3} 33Z`, '#171a12') + '<circle cx="50" cy="19" r="4" fill="#ffcf6b"/>';
        const glasses = !kid && rnd() < (age > 50 ? 0.4 : 0.2);
        if (role === 'security' && !f) out += `<rect x="${50 - gap - 7}" y="${eyeY - 4.5}" width="14" height="9.5" rx="4" fill="#0b0c0f"/><rect x="${50 + gap - 7}" y="${eyeY - 4.5}" width="14" height="9.5" rx="4" fill="#0b0c0f"/>` + line(`M${50 - gap + 6} ${eyeY - 1}L${50 + gap - 6} ${eyeY - 1}`, '#0b0c0f', 2);
        else if (glasses) out += [-1, 1].map(k => `<circle cx="${50 + k * gap}" cy="${eyeY}" r="7" fill="#fff" fill-opacity=".12" stroke="#22262e" stroke-width="1.6"/>`).join('') + line(`M${50 - gap + 7} ${eyeY - 0.5}L${50 + gap - 7} ${eyeY - 0.5}`, '#22262e', 1.6);
        return `<svg class="portrait" viewBox="0 0 100 100" width="${size}" height="${size}" aria-hidden="true" focusable="false">${out}</svg>`;
    }
}

if (typeof module !== 'undefined' && module.exports) module.exports = { People, Portrait, PEOPLE };
