# Checkpoint · Revision 4 (2026-12-16)

## Последние коммиты

- **phase0** (`harness/phase0`, pushed): `cd3e2e0`. В нём спека v2 утверждена owner'ом, PD-WEIGHT-1/2 исправлены (`ead2fee`), черновик prereg записан.
- **holdout** (локальный, не опубликован): `fe7b754`.
  - История очищена от hook logs: старый `f7fd5be` стал `2d5b099`. Деревья совпадают, кроме `logs/`, blob'ов логов не осталось, digest'ы `freeze.json` сходятся.
  - Резервная копия старой истории (с логами): `C:\Andrey\Projects\.harness-ctx\holdout-pre-clean.bundle`. Удалить, когда owner подтвердит.
- **eval worktree** `brit-eval-holdout`: detached на `ead2fee`.

## Сделано в этой сессии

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

В holdout, пункт 1: по `hard-candidates.md` написать `variants-hard.json` (поля `obligation`, `sample: "hard"`, `witness: "WIT-Hnn"`) и `witness-hard.test.ts` по образцу `witness.test.ts`. Затем пункт 2.
