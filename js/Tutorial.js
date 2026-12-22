// =====================================================================
// ОБУЧЕНИЕ В ПЕРВЫЕ ХОДЫ
//
// Карточка-подсказка ведёт новичка по одному действию за раз: открыть
// свою область → набрать войска → закончить ход → бюджет → стройка →
// наука → флот → национальные проекты. Шаг засчитывается сам, когда игрок
// сделал действие. Первые шаги обязательны, остальные (optional) можно
// пролистать кнопкой «Дальше». Пройденное обучение запоминается
// в браузере и больше не показывается.
// =====================================================================
class Tutorial {
    static KEY = 'politics-tutorial-done';

    static isDone() {
        try { return localStorage.getItem(Tutorial.KEY) === '1'; } catch (e) { return true; }
    }

    static markDone() {
        try { localStorage.setItem(Tutorial.KEY, '1'); } catch (e) { /* хранилище недоступно */ }
    }

    constructor(game) {
        this.game = game;
        this.card = document.getElementById('coach');
        this.index = -1;
        this.timer = null;
        const d = game.data;
        const ownOpen = () => {
            const id = game.panelRegion;
            return !!id && d.getRegion(id)?.owner === d.playerCountry;
        };
        const shown = id => document.getElementById(id).classList.contains('active');
        const recruitOpen = () => document.getElementById('recruit-panel').style.display === 'block';
        this.steps = [
            {
                text: 'Это ваша страна. Нажмите на любую её область на карте — откроется карточка области.',
                done: ownOpen,
            },
            {
                text: 'В карточке — население, экономика и войска области. Нажмите «Набрать войска».',
                target: '#recruit-btn',
                done: () => recruitOpen() || d.campaign.recruited,
            },
            {
                text: 'Кнопками + и − выберите, сколько войск нанять, и нажмите «Заказать». Деньги спишутся сразу.',
                target: '#confirm-recruit-btn',
                done: () => d.campaign.recruited,
            },
            {
                text: 'Приказ попал в «План на ход». Нажмите «Конец хода» — пройдёт неделя, придут налоги и войска.',
                target: '#end-turn-btn',
                done: () => d.turn >= 1,
            },
            {
                text: 'Первая неделя прошла. Теперь деньги: нажмите на казну вверху — там бюджет, кредиты и что будет через ход.',
                target: '#money-status', optional: true,
                done: () => shown('finance-modal'),
            },
            {
                text: 'Деньги должны работать. В карточке своей области раскройте «Развитие области» и начните стройку: завод, ферму или дороги.',
                target: '#development-panel', optional: true,
                done: () => d.projects.some(p => p.country === d.playerCountry) || d.campaign.investment,
            },
            {
                text: 'Откройте «Науку» и запустите исследование: новые войска, сильнее экономика, быстрее марш.',
                target: '#sci-btn', optional: true,
                done: () => !!d.countries[d.playerCountry].research,
            },
            ...(d.getCountryRegions(d.playerCountry).some(r => Shipping.coastal(r)) ? [{
                text: 'У вас есть море. Кнопка «Флот»: порты дают доход и строят корабли, а флот прикрывает берег и перекрывает чужую торговлю.',
                target: '#fleet-btn', optional: true,
                done: () => shown('fleet-modal'),
            }] : []),
            {
                text: 'Во «Власти» — налоги, дипломатия и национальные проекты: от медицины до лунной базы. Загляните туда.',
                target: '#gov-btn', optional: true,
                done: () => shown('gov-modal') || shown('grand-modal'),
            },
            {
                text: d.goal === 'peace'
                    ? 'Готово! Ваша цель — мирная победа: три пути видны в «Заданиях». Армию всё же держите — соседи нападают на слабых.'
                    : 'Готово! Чтобы захватывать области, объявите соседу войну («Власть» → «Дипломатия») и нажмите «Наступление» в карточке своей области. За «Задания» платят деньгами и влиянием.',
                final: true,
            },
        ];
        document.getElementById('coach-skip').addEventListener('click', () => this.finish());
        document.getElementById('coach-next').addEventListener('click', () => {
            if (this.steps[this.index]?.final) this.finish(); else this.show(this.index + 1);
        });
    }

    start() {
        this.game.map.focusCountry(this.game.data.playerCountry);
        document.body.classList.add('coach-on');
        this.card.hidden = false;
        this.show(0);
        // Действия игрока идут разными путями (карта, панели, окна), поэтому
        // проще раз в полсекунды проверить условие шага, чем ловить каждый.
        this.timer = setInterval(() => this.check(), 400);
    }

    show(index) {
        this.index = index;
        const step = this.steps[index];
        document.querySelectorAll('.coach-target').forEach(el => el.classList.remove('coach-target'));
        const target = step.target && document.querySelector(step.target);
        if (target) {
            target.classList.add('coach-target');
            // Кнопка может быть ниже края карточки — докручиваем до неё.
            setTimeout(() => { if (target.offsetParent) target.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, 300);
        }
        document.getElementById('coach-step').textContent = `Обучение · ${index + 1} из ${this.steps.length}`;
        document.getElementById('coach-text').textContent = step.text;
        const next = document.getElementById('coach-next');
        next.hidden = !step.final && !step.optional;
        next.textContent = step.final ? 'Понятно, играю!' : 'Дальше';
        document.getElementById('coach-skip').hidden = !!step.final;
    }

    check() {
        // открытое окно карточка не закрывает: крестик должен быть под пальцем
        this.card.classList.toggle('tucked', !!document.querySelector('.modal.active'));
        const step = this.steps[this.index];
        if (!step || step.final) return;
        // Шаг мог выполниться раньше — например, набор без открытой панели.
        let next = this.index;
        while (next < this.steps.length && !this.steps[next].final && this.steps[next].done()) next++;
        if (next !== this.index) this.show(next);
    }

    finish() {
        clearInterval(this.timer);
        document.querySelectorAll('.coach-target').forEach(el => el.classList.remove('coach-target'));
        document.body.classList.remove('coach-on');
        this.card.hidden = true;
        Tutorial.markDone();
    }
}
