# Feasibility · Phase 0

**Статусы:**
- PASS — ожидание подтверждено.
- FAIL — опровергнуто.
- PARTIAL — подтверждено с ограничением.
- NOT RUN — не запускалось.
- BLOCKED — нужно действие owner'а.

**Пока ничего не утверждается об enforcement:** ни один GH-спайк не запускался.

| ID | Ожидание | Факт | Evidence | Статус |
| --- | --- | --- | --- | --- |
| BASE-01 | `npm run harness` воспроизводим ×3 | 3/3 exit 0; везде 31 Node / 6 Chromium / 1 Pact / 13 правил / 5 проб; flaky нет | [baseline.md](baseline.md) | PASS |
| BASE-02 | Stryker baseline domain ≠ UI, категории раздельно | Закоммиченный конфиг падает на dry run (таймаут 5 с). С измерительным override: domain 58,34%, UI 7304 NoCoverage | baseline.md, `harness/baseline/2026-12-16.json` | PARTIAL: нужно решение по таймауту. Воспроизводимость: 2 прогона, 0 расхождений по 8617 мутантам |
| BASE-03 | node:test и Vitest-alias исполняют одни и те же тесты | 25 = 25, имена совпадают, все pass. Canary: fail, skip и todo различаются. Alias поддерживает только `test` | [inventory.md](inventory.md) | PASS для текущего подмножества API |
| BASE-04 | Discovery и manifest совпадают, ID сохраняются | Имена, включая префиксы `ID · `, совпадают. Манифестов пока нет | inventory.md | PARTIAL: сверка манифестов в Phase 2 |
| BASE-05 | Время полного Stryker и WEIGHT-scope | Полный прогон 416 с; file-level `model+mining` 106 с, результаты идентичны полному | baseline.md | PASS (file-level); function-level не проверен |
| GH-01…GH-16 | см. план | не запускалось: нет `gh`, спайк-App, решения о тарифе и кредах | — | BLOCKED (owner) |
| TCB-01, TCB-02 | Классификатор: rename, delete, symlink, unknown, транзитивные зависимости | Классификатора нет; реальный unknown path найден (`logs/` от глобальных hooks) | inventory.md | NOT RUN: прототип после решения owner'а о старте Phase 1 |
| EVID-01 | Отсутствующее или устаревшее evidence отклоняется | Нет evaluator'а. Текущий `evidence()` не проверяет свежесть: читает любые `.node-rules.txt` и `quality.json` на диске | `scripts/rules.ts` | NOT RUN: зафиксирован пробел |
| EVID-02 | Отсутствующий ожидаемый тест ловится | Удаление одного из двух WEIGHT-01 **не** ловится | baseline.md, «Трассировка» | FAIL (ожидаемый пробел, закрывается в Phase 2) |
| ISO-01 | Агент в Docker видит только контекст-пакет | Docker Desktop установлен (client 29.2.1), демон не запущен | inventory.md | BLOCKED (owner: запуск Docker) |
| ISO-02 | Canary вне контекста недоступен | — | — | NOT RUN |

## Решения, которые нужны от owner'а

1. **Таймаут мутационного прогона.** Варианты:
   - (а) добавить `testTimeout` в `vitest.mutation.config.ts` (это изменение TCB: конфиг измерения);
   - (б) оставить как есть и проверить CI на Linux;
   - (в) сократить объём 3000-layout-теста только для мутационного набора.

   Рекомендация: (а) с явным значением, например 30 000 мс, и записью в baseline.
2. **Ветка `harness/codeql`**: смержить с закреплением SHA и правкой `security-canary.yml` или отложить.
3. **`.gitattributes`** (`* text=auto eol=lf`, `dist/index.html -text` или `eol=lf`), чтобы сборка на Windows совпадала с CI. Это изменение затронет нормализацию всего репозитория.
4. **Условия для GH-спайков**: установка `gh`, спайк-репозиторий или ветки, регистрация спайк-App, механизм изоляции App-кредов.
5. **Docker Desktop** для ISO-01/02.
6. **Решения из Revision 4**:
   - лимит времени и денег на Ph0–3;
   - хранение holdout;
   - пороги эксперимента;
   - допустимое остаточное окно гонки;
   - нужен ли prospective spike до Phase 4.
