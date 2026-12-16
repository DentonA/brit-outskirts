# Checkpoint · Revision 4 (2026-12-16)

## Интегрированная версия WEIGHT · 47 тестов L1

- [PR #4](https://github.com/DentonA/brit-outskirts/pull/4) слит в `harness/phase0`. Базовая версия для повторной валидации — `5a92d4a0d6c871fb0b753ea9ec97d66af011c1fd`. Родители — `c90c78c16887aa6aebaeaa0864eabec324155d08` и одобренный владельцем `503a13f928149351057b3773d037ef48afc824e0`. Дерево слияния совпадает с одобренным HEAD. Запись approval для 16 путей TCB находится в PR.
- После слияния `npm run harness` прошёл с кодом 0. Прошли 32 основных теста, 47 L1 и CONTRACT-01, 6 тестов Chromium, 13 правил приёмки и Pact. Все 5 мутаций probe обнаружены. Исходные 46 примеров L1 сохранены. Добавлен пример OBL-WEIGHT-1 по T-WEIGHT-1 для надетой сумки с содержимым.
- **Holdout на новой версии проверен** (holdout `b1a5f27`). Исходная выборка: clean и R/A VALID; 14 из 14 hidden CONFIRMED и все обнаруживаются L1 (точные ID записаны); единственное отличие от прогона на 46 кейсах — новый кейс OBL-WEIGHT-1 ловит disclosed D02. Контроли валидатора дают INVALID. `freeze.json` не изменён.

## Открытые ограничения Revision 4

- Уровень E1 остаётся локальным и кооперативным. Внешнее принуждение и доверенный evaluator отложены до Phase 4. Перед слиянием классификатор показал 18 unresolved, включая 4 рассмотренные новые диагностики. Нарушений границы SUT не было.
- Phase 2 открыта. На одобренном HEAD trace закрыл 9/15 обязательств. Открыты OBL-WEIGHT-2, -7, -9, -10, -12 и -15. Подробности проверок — в [отчёте E1](revise-e1.md).
- Реальный независимый L2 не проверен. Проверяются feature, роль, manifest, состав и digest пакета. Подлинность provenance, происхождение контекста и изоляция verifier не подтверждены. Совместную замену пакета и provenance локальные проверки не исключают. Одобрение повторной заморозки остаётся процедурным.
- Сохраняются риск общего авторства L1 и исходного корпуса и ограничение интерпретации вклада L2. Решение Phase 3 не принято. Критерии и пороги эксперимента не изменены.

## Состояние до интеграции по checkpoint c90c78c

- **phase0** (`harness/phase0`, pushed): `cd3e2e0`. В нём спека v2 утверждена owner'ом, PD-WEIGHT-1/2 исправлены (`ead2fee`), черновик prereg записан.
- **holdout** (локальный, не опубликован): `fe7b754`.
  - История очищена от hook logs: старый `f7fd5be` стал `2d5b099`. Деревья совпадают, кроме `logs/`, blob'ов логов не осталось, digest'ы `freeze.json` сходятся.
  - Резервная копия старой истории (с логами): `C:\Andrey\holdout-backup\holdout-pre-clean.bundle` (перенесена из `.harness-ctx` 2026-12-16: вне каталогов, из которых монтируются пакеты агентов; `git bundle verify` ok). Хранить до решения owner'а.
- **eval worktree** `brit-eval-holdout`: detached на `ead2fee`.

## Исторические результаты до интеграции

- **D-1, подтверждено точными ID** (`corpus/WEIGHT/l1-detection-original.json` в holdout). Все 14 hidden-дефектов CONFIRMED своими witness. Каждый из них роняет и ≥1 кейс L1. Все падения — assertion, прогоны валидны.
- **Критерии hard-выборки** зафиксированы **до** написания дефектов: `corpus/WEIGHT/hard-sample-criteria.md`, коммит holdout `f24bdf7`.
- **Валидатор** получил `--set hard`, `--out`, точные ID падений и `L1_DETECTED`. Замороженный исходный корпус не изменён.

## Выполнено по порядку checkpoint (2026-12-16, после интеграции)

1. **Hard-выборка** записана, проверена и заморожена (holdout `8004dbc`): 11 дефектов, все CONFIRMED своими witness, ни один не обнаруживается L1 (47), 0 исключено; clean и R/A VALID. `freeze-hard.json`; исходный `freeze.json` побайтно не изменён. Описания дефектов только в holdout.
2. **Prereg зафиксирована** до первого прогона B/C: [WEIGHT-prereg.md](experiments/WEIGHT-prereg.md). Первичная метрика и пороги Revision 4 на исходной выборке без изменений; вторичная — вклад L2 сверх A∪L1, отдельно по выборкам; digests и коммиты holdout.
3. `costs.csv` дополнен.

4. **Подготовка B/C слита** (2026-12-16): `harness/prerun-bc` → `harness/phase0` fast-forward на одобренный owner `c62824a` (Codex APPROVE). Регрессия после слияния:
   - `harness:selftest` 80/80;
   - `check` 32 + 48;
   - `npm run harness`, probe 5/5;
   - classify: 0 forbidden, 6 REQUIRES_REVIEW (локальные `.phase0-canary/`);
   - `spec:check`;
   - ISO-01 и оба его контроля;
   - образ агента на закреплённом id.
5. **Подготовка оценки Phase 3 без токена.** Ветка `harness/phase3-eval` одобрена owner'ом и слита fast-forward: `harness/phase0` = `bc8c3e5`. Состав:
   - калькулятор `harness/core/experiment.ts` с проверкой входа. Вход проверяется на полноту и идентичность корпуса, уникальные replicate и прогоны генерации, порядок из prereg и валидность базовой линии. INVALID в базе даёт неопределённое обнаружение. Совпадающий digest набора только записывается. Покрытие: self-test EXP-00..13 (18 тестов), регрессия на 5 контрпримеров ложного MET из ревью owner, 25 из 25 целевых мутантов убиты. Реальные A и L1 проходят проверку входа без пересчёта;
   - в holdout `tools/evaluate-suite.ts` с тремя инвариантами: каждый ожидаемый кейс ровно один раз; восстановление в `finally` с побайтной проверкой и отказом стартовать на изменённом worktree; spawn error, таймаут и аварийный выход всегда INVALID. Негативные контроли все проходят;
   - L1 перепроверен новым инструментом (36/36 совпадают с валидатором);
   - базовая линия A вычислена, только числа: в [prereg](experiments/WEIGHT-prereg.md);
   - операционализация расчёта записана в prereg до B/C.

6. **Регрессия после слияния `bc8c3e5`:**
   - `harness:selftest` 98/98;
   - `npm run harness` с кодом 0, probe 5/5;
   - classify: 0 forbidden, 6 REQUIRES_REVIEW (`.phase0-canary/`);
   - `spec:check` WEIGHT ok;
   - образ агента на закреплённом id `1fae45e4…`.

   ISO-01 не перезапускался: в слиянии нет изменений контейнера и запуска.

## Что осталось по Revision 4

- **Phase 3 (WEIGHT)**: прогоны B/C (3 replicate), оценка, отчёт, Decision Gate — **заблокировано R-TOKEN**.
- **Phase 2** закрытие: L2 verifier, `harness:import`, trace с L2 (открытые OBL-2, -7, -9, -10, -12, -15) — тоже требует прогона агента в контейнере (R-TOKEN). Без токена можно только L1/L3, но L1 расширять сейчас нельзя: prereg и freeze привязаны к 47 кейсам.
- **Phase 0 GH-спайки** — нужны действия owner'а (см. блокеры).

## Блокеры (нужен owner)

- **R-TOKEN не принят.** Необязательная запись токена в артефакты устранена в ветке `harness/iso02-redact`, она ждёт одобрения owner:
  - промпт ISO-02 запрещает выводить значения секретов, агент проверяет только имена, количество совпадений и canary;
  - host-side redaction точного токена в журнале, stderr и файлах пакета до аудита и хешей;
  - отзыв токена в Anthropic Settings → Account → Where you're logged in.

  Остаточный риск остаётся: агент может прочитать собственный токен. Процедура в [isolation.md](isolation.md). Поэтому заблокированы ISO-02 и прогоны B/C Phase 3: verifier в контейнере, `harness:import`/`verify` L2, trace, `slices/WEIGHT.md`, Decision Gate Phase 3.
- **Прежние:** `gh`, spike-репозиторий и Apps для GH-*, приватный GitHub-репозиторий holdout (история уже чистая), удаление `security-canary.yml`, судьба резервной копии `holdout-pre-clean.bundle`.

## Точный следующий шаг

Незаблокированных задач Phase 2–3 без настоящего токена не осталось: A, L1 и калькулятор готовы. Следующий шаг — решение owner'а по R-TOKEN (или альтернативному способу запуска агентов B/C). После принятия: ISO-02 (`npm run harness:isolated -- iso02 ..\.harness-ctx\ISO02-run1 --owner-accepted-token-risk --model claude-sonnet-5-5`, инструкция в [isolation.md](isolation.md)), затем первый replicate B/C. Пункты «Нужно закрыть до первого прогона» закрыты и слиты (`c62824a`). Порядок replicate:

1. Пакеты C и B: `npm run harness:context -- WEIGHT --role verifier [--with-source]`.
2. Прогон агента: `--model claude-sonnet-5-5 --effort high --max-minutes 30`, файлы промптов из prereg.
3. `harness:import`: невалидный прогон не импортируется.
4. В eval worktree: `evaluate-suite.ts --name B1|C1 --files <импортированные тесты>`.
5. Калькулятор.

Параллельно owner может выполнить GH-спайки Phase 0.
