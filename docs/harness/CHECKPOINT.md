# Checkpoint · Revision 4 (2026-12-16)

## Интегрированная версия WEIGHT · 47 тестов L1

- [PR #4](https://github.com/DentonA/brit-outskirts/pull/4) слит в `harness/phase0`. Базовая версия для повторной валидации — `5a92d4a0d6c871fb0b753ea9ec97d66af011c1fd`. Родители — `c90c78c16887aa6aebaeaa0864eabec324155d08` и одобренный владельцем `503a13f928149351057b3773d037ef48afc824e0`. Дерево слияния совпадает с одобренным HEAD. Запись approval для 16 путей TCB находится в PR.
- После слияния `npm run harness` прошёл с кодом 0. Прошли 32 основных теста, 47 L1 и CONTRACT-01, 6 тестов Chromium, 13 правил приёмки и Pact. Все 5 мутаций probe обнаружены. Исходные 46 примеров L1 сохранены. Добавлен пример OBL-WEIGHT-1 по T-WEIGHT-1 для надетой сумки с содержимым.
- **Holdout на новой версии — UNVERIFIED.** Изменились L1, состав `testBundleDigest` и проверки E1. Прежние 14/14 относятся к версии с 46 примерами. При интеграции Holdout и eval-worktree не открывались.

## Открытые ограничения Revision 4

- Уровень E1 остаётся локальным и кооперативным. Внешнее принуждение и доверенный evaluator отложены до Phase 4. Перед слиянием классификатор показал 18 unresolved, включая 4 рассмотренные новые диагностики. Нарушений границы SUT не было.
- Phase 2 открыта. На одобренном HEAD trace закрыл 9/15 обязательств. Открыты OBL-WEIGHT-2, -7, -9, -10, -12 и -15. Подробности проверок — в [отчёте E1](revise-e1.md).
- Реальный независимый L2 не проверен. Проверяются feature, роль, manifest, состав и digest пакета. Подлинность provenance, происхождение контекста и изоляция verifier не подтверждены. Совместную замену пакета и provenance локальные проверки не исключают. Одобрение повторной заморозки остаётся процедурным.
- Сохраняются риск общего авторства L1 и исходного корпуса и ограничение интерпретации вклада L2. Решение Phase 3 не принято. Критерии и пороги эксперимента не изменены.

## Состояние до интеграции по checkpoint c90c78c

- **phase0** (`harness/phase0`, pushed): `cd3e2e0`. В нём спека v2 утверждена owner'ом, PD-WEIGHT-1/2 исправлены (`ead2fee`), черновик prereg записан.
- **holdout** (локальный, не опубликован): `fe7b754`.
  - История очищена от hook logs: старый `f7fd5be` стал `2d5b099`. Деревья совпадают, кроме `logs/`, blob'ов логов не осталось, digest'ы `freeze.json` сходятся.
  - Резервная копия старой истории (с логами): `C:\Andrey\Projects\.harness-ctx\holdout-pre-clean.bundle`. Удалить, когда owner подтвердит.
- **eval worktree** `brit-eval-holdout`: detached на `ead2fee`.

## Исторические результаты до интеграции

- **D-1, подтверждено точными ID** (`corpus/WEIGHT/l1-detection-original.json` в holdout). Все 14 hidden-дефектов CONFIRMED своими witness. Каждый из них роняет и ≥1 кейс L1. Все падения — assertion, прогоны валидны.
- **Критерии hard-выборки** зафиксированы **до** написания дефектов: `corpus/WEIGHT/hard-sample-criteria.md`, коммит holdout `f24bdf7`.
- **Валидатор** получил `--set hard`, `--out`, точные ID падений и `L1_DETECTED`. Замороженный исходный корпус не изменён.

## Незавершённое (по порядку)

1. **Hard-выборка.** Написать `corpus/WEIGHT/variants-hard.json`, `witness-hard.test.ts`, `witness-hard.manifest.json`. Кандидатов 11, цель — не меньше 8 принятых. Список кандидатов лежит **только** в holdout: `corpus/WEIGHT/hard-candidates.md`. Здесь его не раскрываем, этот репозиторий доступен агентам.
2. **Проверка выборки.** Запуск из eval worktree: `node --import tsx ../brit-outskirts-holdout/tools/validate-corpus.ts . --set hard`. Принимаются CONFIRMED, `L1_DETECTED` исключаются с причиной. Контроли R/A должны остаться VALID. Затем `--controls`.
3. **Freeze hard-выборки.** Записать `freeze-hard.json`. Можно расширить `tools/freeze.ts` параметром набора. Исходный `freeze.json` не трогать.
4. **Обновить `docs/harness/experiments/WEIGHT-prereg.md`:**
   - первичное сравнение A/B/C и пороги Revision 4 — на исходной выборке, без изменений;
   - вторичное — вклад L2 относительно A∪L1;
   - исходную и hard-выборку показывать раздельно;
   - holdout-коммиты и digest'ы;
   - отметка «спека утверждена owner'ом».
   Закоммитить до любого прогона B/C.
5. **Записи по сессии:** `costs.csv`, этот checkpoint.

## Блокеры (нужен owner)

- **R-TOKEN не принят.** Поэтому заблокированы ISO-02 и прогоны B/C Phase 3: verifier в контейнере, `harness:import`/`verify` L2, trace, `slices/WEIGHT.md`, Decision Gate Phase 3.
- **Прежние:** `gh`, spike-репозиторий и Apps для GH-*, приватный GitHub-репозиторий holdout (история уже чистая), удаление `security-canary.yml`.

## Точный следующий шаг

До продолжения эксперимента в изолированной среде повторно валидировать Holdout на `5a92d4a0d6c871fb0b753ea9ec97d66af011c1fd` с 47 тестами L1. Зафиксировать SHA и новые digest, повторить исходный корпус, witness и контроли R/A, пересчитать `L1_DETECTED` с точными ID. Сохранить результаты отдельно от исторических, не меняя исходный freeze. Если hard-выборка уже сформирована, повторить её проверку на той же версии.

Затем продолжить пункт 1 по `hard-candidates.md` с полями `obligation`, `sample: "hard"`, `witness: "WIT-Hnn"` и `witness-hard.test.ts` по образцу `witness.test.ts`. Затем пункт 2.
