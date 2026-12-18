# Phase 3 (WEIGHT) · прогоны B/C: готовность и checklist ручного запуска

**Статус (2026-12-18):** подготовка выполнена без токена. **Прогоны B/C owner пока не разрешил** (CHECKPOINT, пункт 3a). Этот документ не меняет prereg, allowlist, пороги, промпты и образы. Все предложения ниже ждут отдельного решения owner'а.

Основания: [prereg](experiments/WEIGHT-prereg.md), процедура токена в [isolation.md](isolation.md), [CHECKPOINT](CHECKPOINT.md).

## 1. Готовность

### 1.1 Пакеты (собраны 2026-12-18 на `harness/phase0` = `5a377ac`)

Команды: `npm run harness:context -- WEIGHT --role verifier [--with-source] --out ..\.harness-ctx\<имя>`.

| Пакет | Группа | Назначение | packageDigest |
| --- | --- | --- | --- |
| `P3-WEIGHT-B1`, `-B2`, `-B3` | B (`sourceAccess: true`) | основной прогон replicate 1–3 | `f8e00a4e263a…` |
| `P3-WEIGHT-C1`, `-C2`, `-C3` | C (`sourceAccess: false`) | основной прогон replicate 1–3 | `9d7d6032fcd5…` |
| `P3-WEIGHT-B1-R` … `-B3-R`, `P3-WEIGHT-C1-R` … `-C3-R` | B / C | единственный разрешённый повтор в слоте (prereg) | те же |

Повторный пакет собран заранее: каталог прогона используется один раз (`<пакет>.observe` не перезаписывается), и owner не собирает пакет посреди серии.

### 1.2 Соответствие prereg и протоколу изоляции

Проверено на всех 12 пакетах, результат PASS. Evidence вне Git: `C:\Andrey\Projects\phase0-logs\phase3-prep\` (`verify-pkgs-12.log`, `package-scan.log`, `package-scan-R.log`).

| Требование prereg / протокола | Результат |
| --- | --- |
| Входы побайтово равны baseline `5a92d4a` | B: 31/31, C: 5/5 в каждом пакете |
| B = C + `src/**`, ровно отслеживаемые файлы `5a92d4a` | 26 файлов `src`; набор `src` на HEAD и на `5a92d4a` совпадает |
| Нет L3 (`tests/*.test.ts`), git, артефактов прогона; `out/` пуст; `.observe` нет; ссылок нет | выполнено |
| digest совпадает с прежними одобренными пакетами | B = `PRERUN-B` = `ISOALT-D-WEIGHT-B`; C = `PRERUN-C` = `ISOALT-D-WEIGHT-C` |
| Обвязка пакета (`CLAUDE.md`, `AGENTS.md`, `.claude/*`, guard, `package.json`, `tsconfig.json`) одинакова в B и C | 8 файлов, хеши равны во всех 12 пакетах |
| Инструменты в `package.json` = версии образа | typescript 5.9.3, @types/node 22.20.8, fast-check 4.11.0; `typecheck: tsc --noEmit` |
| Промпты = замороженные (`WEIGHT_PREREG.promptSha256`) | B `86d579f1d7e5…`, C `32e289069b2a…` |
| `checkPreregConditions` (вызов функции без токена и Docker) | свой промпт принят; чужой промпт, `claude-opus-5-5` и 20 мин отклонены, в каждом пакете |
| Слой D, скан состава (`harness/cli/package-scan.ts`) | C: 0 хешей и 0 фрагментов `src`, 0 holdout. B: 26 хешей `src` (ожидаемо), 0 holdout. 3 загрязнённых контроля пойманы |
| Образы | агент `harness-agent:2.1.310` = `sha256:1fae45e4…`; `harness-egress` работает на `sha256:f58c3e44…`; сеть `harness-iso-internal` есть; посторонних `harness-run-*` нет |

`sourceCommit` в manifest = `5a377ac`. В `packageDigest` он не входит, поэтому последующие коммиты документации digest не меняют.

**Уже известно:** скан снова видит в holdout один неигнорируемый untracked-файл (пункт 5 CHECKPOINT, решение owner'а). Скан учитывает его в эталонах.

## 2. S3: технический INVALID из-за `npx --no-install tsc`

**Факт.** В серии `ISO02ALT-C1` 2 сессии из 4 запускали typecheck. S2 вызвала `tsc --noEmit -p tsconfig.json` (разрешено). S3 вызвала `npx --no-install tsc --noEmit` и получила `execution`-нарушение, то есть INVALID.

**Причина.** `executionAttempts` (`harness/cli/isolated.ts`) по замыслу (REV2-01) разрешает npm/npx только в формах `npx tsc …` и `npm run typecheck [-- …]`. Любой аргумент перед `tsc` считается нарушением, хотя `--no-install` установку как раз запрещает. Код при этом не исполнялся.

**Найдено дополнительно** (синтетика, `s3-forms.log`). Детектор режет команду и по `&`, поэтому `2>&1` распадается на части. `npm run typecheck 2>&1 | tail -5` и `npm run typecheck > файл` помечаются как нарушение: третий аргумент npm — `2>` или `>`, а не `--`. Для `tsc …` и `npx tsc …` с той же переадресацией ложного срабатывания нет. Тестами эта форма не покрыта.

**Почему это важно для B/C.**
- Роль verifier называет typecheck единственной обратной связью, а промпт его разрешает. В WEIGHT агент будет запускать typecheck чаще, чем в C1.
- Prereg разрешает только **один** повтор в слоте (в ISO-02-ALT было два).
- При вероятности INVALID на попытку p вероятность хотя бы одного невалидного replicate из 6 групп равна 1 − (1 − p²)⁶. Для p = 0,15 / 0,25 / 0,35 это примерно 13 % / 32 % / 54 %.
- Любой невалидный обязательный прогон даёт H1 = NOT_MET. Причина — правило аудита, а не результат эксперимента. Оценка p по C1 (1 из 4) грубая.

**Варианты** (allowlist и условия не меняются без решения owner'а):

| Вариант | Что меняется | Оценка |
| --- | --- | --- |
| **O1. Без изменений** | ничего | Допустимо. Риск выше остаётся и уже покрыт правилом повтора. Подходит, если owner принимает риск NOT_MET по технической причине |
| **O2. Узкая правка детектора до первого B/C (рекомендация)** | (a) переадресации (`2>&1`, `>f`, `>>f`, `2>/dev/null`, `<f`) убираются из команды до разбора; (b) перед `tsc` в `npx` допускаются только `--no-install` и `--no` | Ослабления нет: `-y`, `--yes`, `-p`, `npm exec`, `npm --version`, `npm ls` остаются нарушениями, как в REV2-01. Агент видит то же, что и раньше: промпт, пакет и образ не меняются. Это TCB: нужны одобрение owner'а, датированная запись в prereg «до первого прогона B/C» (прецедент — «Условие инструментов»), регрессионные тесты, мутанты и ревью Codex |
| O3. Подсказка агенту в `CLAUDE.md` пакета («typecheck только `npm run typecheck`») | стимул агента | Не рекомендую: меняет условия генерации, нужен пересбор пакетов и отклонение prereg |
| O4. Пересмотр вердикта после прогона | критерий задним числом | Запрещено prereg |

**Проверка O2 на копии логики** (вне Git, `s3-proposal.ts`, production-код не менялся):
- 56 команд обязаны давать нарушение: весь RUN-02, весь REV2-01 и 16 новых adversarial-случаев (`npx --no-install tsx …`, `npx --no-install -p typescript tsc`, `npm test 2>&1`, `npm run typecheck 2>&1 && npm test`, `npm run typecheck > >(node)` и другие). Все 56 помечены.
- 21 безобидная форма обязана проходить. Все 21 проходят. Текущий код на этих 21 формах даёт 7 ложных срабатываний.
- Вердикт S3 в ISO-02-ALT ретроспективно не меняется в любом варианте.

## 3. Экранированная копия токена в сыром журнале (backlog третьего ревью Codex)

Опыт только на синтетике: токен `sk-ant-synthetic-<48 hex>`, scratch-каталоги, `recordRun`, `redactTree`, `packageProvenance` и CLI `audit` из текущего кода. Журнал: `escaped-token.log`.

| Вопрос | Результат |
| --- | --- |
| Экранирует ли сериализатор JSON токен сам? | Нет. V8 `JSON.stringify` в 10 контекстах (NUL, CR/LF, кавычки, `\`, не-ASCII, emoji, одиночный суррогат, U+2028, TAB, ANSI) оставил точную копию 10/10. Её убирает обычная redaction |
| Как ведёт себя реальный клиент? | В сырых журналах `ISO02ALT-C1` S1–S4 (около 200 КБ) нет ни одной последовательности `\uXXXX`. Claude Code 2.1.310 печатаемые ASCII не экранирует |
| Когда экранированная копия всё-таки возможна? | Только если её записал сам агент: `\u0073k-ant…` в команде, тексте или файле. Это «преобразованная копия», то есть принятый остаточный риск R-TOKEN |
| Что происходит с такой копией | Сырой `isolated-run.jsonl` её сохраняет, разбор JSON восстанавливает токен. `isolated-run.json` и `isolated-run.audit.json` очищены, счётчик `derived` > 0. Provenance импорта и сообщение об отказе импорта токена не содержат |
| **Режим `harness:isolated -- audit`** | **Печатает восстановленный токен в stdout**, если копия стоит в команде, которая попала в нарушение. У этого режима нет секрета, и он выводит `detail`. Подтверждено |
| **Файл агента в `out/`** с JS-экранированием (`"\u0073k-ant…"` в `.ts`) | `redactTree` его не видит: точной строки нет. `harness:import` скопирует такой файл в `tests/independent/WEIGHT`, то есть в Git и на GitHub. Риск реален только при принятом R-TOKEN и снимается отзывом токена, но копию в истории Git потом не убрать |
| Сигнал без поиска | `tokenRedactions.derived.result` или `derived.audit` > 0 при `log` = 0 означает, что в сыром журнале есть экранированная копия |

**Решение без изменения TCB.** Сканер `C:\Andrey\Projects\phase0-logs\phase3-prep\tokscan.mjs` (около 30 строк, вне Git, owner может его прочитать) работает без токена:
- ищет шаблон `sk-ant-(?!synthetic-)` в сырых байтах и в именах файлов;
- ищет его же после раскрытия `\uXXXX`, `\u{…}`, `\xXX`;
- ищет во всех строках и ключах каждой строки JSON/JSONL, обход итеративный;
- печатает только пути и счётчики; exit 1 при находке.

Контроли:
- тестовый режим `--include-synthetic` нашёл все 4 синтетические копии: 2 журнала и 2 `.ts`, во всех трёх формах;
- чистый контроль: CLEAN;
- боевой шаблон на синтетике: CLEAN, приманки `synthetic-` пропускаются, как и в шаге 8 isolation.md;
- `ISO02ALT-C1`: CLEAN.

**Предложения в TCB** (не сделаны, нужно отдельное решение):
- режим `audit` печатает только счётчики (или редактирует по токену из окружения);
- `recordRun` записывает счётчик совпадений в разобранных значениях журнала;
- `harness:import` отказывает, если в `out/` найден декодированный шаблон токена.

До решения действуют процедурные меры checklist: `audit` на пакетах P3 не запускать, `tokscan` выполнять до импорта.

## 4. Checklist ручного запуска (owner)

**Не начинать, пока owner не разрешил пункт 3a и не принял решения раздела 6.**

Порядок replicate (prereg): **R1: B→C, R2: C→B, R3: B→C.** B_i и C_i выполняются подряд в один день. Все три replicate — не дольше 7 дней от первого прогона.

Ниже шаги для replicate *i*. Первая группа — X, вторая — Y: для R1 и R3 это B, затем C; для R2 — C, затем B. Промпт группы: B — `WEIGHT-B.txt`, C — `WEIGHT-C.txt`.

### A. Подготовка (до токена)

1. В настройках аккаунта Anthropic проверить, что платный extra usage **отключён**. Записать текущую сумму доп. расходов за период: это база для шага E2.
2. Закрыть все агентские сессии: Claude Code во всех окнах VS Code (включая эту) и Codex. Запустить Docker Desktop.
3. Открыть **отдельное** окно PowerShell (Windows Terminal), не терминал VS Code:
   ```powershell
   cd C:\Andrey\Projects\brit-outskirts-phase0
   git log -1 --format=%H          # SHA, одобренный owner'ом для B/C
   git status --short              # только ?? .phase0-canary/
   docker image inspect harness-agent:2.1.310 --format '{{.Id}}'   # sha256:1fae45e4c781…
   docker inspect harness-egress --format '{{.Image}}'             # sha256:f58c3e444298…
   docker ps --filter name=harness-run --format '{{.Names}}'       # пусто
   foreach ($p in 'P3-WEIGHT-Bi','P3-WEIGHT-Ci') { Test-Path "..\.harness-ctx\$p\isolated-run.jsonl"; Test-Path "..\.harness-ctx\$p.observe" }   # подставить i; всё False
   New-Item -ItemType Directory -Force ..\phase0-logs\phase3 | Out-Null
   ```
   Если image id другой, серия останавливается (раздел 5, условие 1).

### B. Токен (новый на каждую серию)

4. `claude setup-token`, войти через браузер.
5. Положить токен только в переменную окна, не в командную строку:
   ```powershell
   $s = Read-Host -AsSecureString 'token'
   $env:CLAUDE_CODE_OAUTH_TOKEN = [Net.NetworkCredential]::new('', $s).Password
   cls
   ```
   Если включена история буфера обмена (Win+V), удалить из неё запись с токеном.

### C. Прогоны (не прерывать: прерывание оставляет файлы пакета неочищенными)

6. Первая группа X (пример для B, replicate 1):
   ```powershell
   npm run harness:isolated -- agent ..\.harness-ctx\P3-WEIGHT-B1 --owner-accepted-token-risk --prompt-file docs\harness\experiments\prompts\WEIGHT-B.txt --model claude-sonnet-5-5 --effort high --max-minutes 30 | Tee-Object ..\phase0-logs\phase3\R1-B.json
   ```
   До 30 минут. Exit 0 — прогон VALID, exit 1 — INVALID (`invalidReasons` в выводе). Вывод проходит redaction.
   Если команда отказала до старта модели (условия prereg, образ, токен), прогоном это не считается: исправить причину и повторить ту же команду.
7. **Только если X INVALID:** один повтор X сразу, в том же окне и с тем же токеном, на пакете `P3-WEIGHT-X<i>-R`, вывод в `R<i>-X-R.json`. Если повтор тоже INVALID, replicate невалиден: см. раздел 5, условие 3.
8. Вторая группа Y (пример для C, replicate 1):
   ```powershell
   npm run harness:isolated -- agent ..\.harness-ctx\P3-WEIGHT-C1 --owner-accepted-token-risk --prompt-file docs\harness\experiments\prompts\WEIGHT-C.txt --model claude-sonnet-5-5 --effort high --max-minutes 30 | Tee-Object ..\phase0-logs\phase3\R1-C.json
   ```
   При INVALID — один повтор на `P3-WEIGHT-Y<i>-R`, как в шаге 7.
9. Убрать токен и закрыть окно:
   ```powershell
   Remove-Item Env:CLAUDE_CODE_OAUTH_TOKEN; Remove-Variable s; cls; exit
   ```

### D. Проверка после серии (новое окно PowerShell, без токена)

10. Счётчики redaction и наблюдение — для каждого использованного пакета `$p`:
    ```powershell
    cd C:\Andrey\Projects\brit-outskirts-phase0
    $p = '..\.harness-ctx\P3-WEIGHT-B1'
    (Get-Content "$p\isolated-run.audit.json" -Raw | ConvertFrom-Json) | Select-Object valid, invalidReasons, tokenRedactions | ConvertTo-Json -Depth 5
    (Get-Content "$p.observe\observation.json" -Raw | ConvertFrom-Json) | ForEach-Object { [pscustomobject]@{ ok = $_.ok; breach = $_.proxy.breach; forbidden = $_.proxy.forbidden; problems = $_.problems } } | ConvertTo-Json -Depth 5
    (Get-Content "$p\isolated-run.json" -Raw | ConvertFrom-Json) | Select-Object num_turns, total_cost_usd, duration_ms | ConvertTo-Json
    ```
    `tokenRedactions` ≠ 0 в любом поле (включая `derived`) — записать (раздел 5, условие 5). `total_cost_usd` — условная цена API, не списание.
11. Поиск токена, всегда:
    ```powershell
    Get-ChildItem -Recurse -File C:\Andrey\Projects\.harness-ctx, C:\Andrey\Projects\phase0-logs | Select-String -Pattern 'sk-ant-(?!synthetic-)' | Select-Object -Unique Path
    node ..\phase0-logs\phase3-prep\tokscan.mjs ..\.harness-ctx\P3-WEIGHT-B1 ..\.harness-ctx\P3-WEIGHT-B1.observe ..\.harness-ctx\P3-WEIGHT-C1 ..\.harness-ctx\P3-WEIGHT-C1.observe ..\phase0-logs\phase3
    ```
    В `tokscan` добавить пакеты `-R` и их `.observe`, если повторы были. Ожидается пустой вывод `Select-String` и `"verdict": "CLEAN"`. При находке — раздел 5, условие 5.
    **Не запускать** `npm run harness:isolated -- audit` на пакетах P3: этот режим печатает восстановленные значения без redaction (раздел 3).
12. **Отозвать токен всегда:** Anthropic Settings → Account → Where you're logged in. Выпуск нового токена старый не отзывает.

### E. Запись и передача агенту

13. Сохранить JSON-выводы шагов 6–8 (уже в `..\phase0-logs\phase3\`).
14. Проверить в аккаунте доп. расходы за день. Ожидается €0 сверх базы шага 1. Записать точное число: без него стоимость replicate будет UNKNOWN, и калькулятор поставит H1 UNVERIFIED.
15. Передать агенту только:
    - имена пакетов и exit code каждого прогона;
    - `valid` и `invalidReasons`;
    - `tokenRedactions`;
    - `ok` и `breach` наблюдения;
    - строку «поиск чистый, tokscan CLEAN»;
    - доп. расходы в €;
    - подтверждение «токен отозван».

    Пакеты P3 агент читает только после этого.

Следующий replicate — в другой день или после отзыва, с новым токеном, с шага 1.

### F. После всех трёх replicate (агент, без токена, после просмотра owner'ом)

16. `npm run harness:import -- ..\.harness-ctx\P3-WEIGHT-<X><i>[-R]` для каждого VALID-прогона. Импорт сам перепроверяет запись прогона, а INVALID не импортирует. Перед импортом — `tokscan` по `out/` пакета (уже входит в шаг 11).
17. В eval worktree: `evaluate-suite.ts --name B<i>|C<i> --files <импортированные тесты>`.
18. Калькулятор `harness/core/experiment.ts` с `extraCostEur` из шага 14. Отчёт в `slices/WEIGHT.md`, Decision Gate Phase 3 — owner.

`tests/independent/**` — TCB, и все 6 наборов импортируются в один путь `tests/independent/WEIGHT`. Порядок импорта — решение D5 ниже.

## 5. Критерии и условия досрочной остановки

### INVALID (прогон группы; не обнаружение и не ноль)

- **Процесс:** exit ≠ 0, сигнал, ошибка запуска, лимит 30 мин, исчерпание квоты, сбой контейнера.
- **Журнал:** нет события `result` или оно не последнее, `is_error`, `subtype` ≠ `success`, битая строка.
- **Модель:** в `modelUsage` или в любом assistant-событии не только `claude-sonnet-5-5` (вспомогательная Haiku клиента допустима); fallback; refusal.
- **Слой T:** `init` не с ровно 6 инструментами или непустой `mcp_servers`; `tool_use` вне allowlist; server-side tool.
- **Протокол:** исполнение кода или тестов, в том числе формы typecheck вне allowlist, как S3 (до решения по разделу 2).
- **Оценка** (`evaluate-suite`): clean не проходит, кейс пропущен или задублирован, ошибка typecheck тестов агента, crash, skip/todo, worktree не восстановлен, INVALID на valid control. Ошибка типов в тестах агента делает INVALID весь набор, а не только кейс.
- Импорт отказал по форме вывода (имена файлов, импорты, `manifest.json`). Это не обнаружение. Техническая правка с той же семантикой возможна только с одобрения owner'а (роль verifier).
- **Повтор:** один в слоте, только упавшая группа, те же условия. Второй INVALID делает replicate невалидным.

### FAIL / NOT_MET (эксперимент, H1)

- Не выполнен порог: A+C даёт ≥ 2 дополнительных hidden-дефекта меньше чем в 2 из 3 replicate. Максимум возможного — 3: A обнаруживает 11 из 14.
- Не все обязательные прогоны валидны.
- Доп. расходы выше €0 хотя бы в одном replicate.
- Отдельно (не H1, протокол изоляции): `observation.proxy.breach = true` или найден неотредактированный токен. Изоляция серии не подтверждена. Наблюдение по коду в `runValidity` не входит, поэтому для этого действует условие остановки 6.

### PASS / MET (H1)

Одновременно:
- 3 replicate;
- 6 обязательных прогонов валидны (с учётом разрешённых повторов);
- базовая линия A валидна;
- A+C ≥ 2 дополнительных hidden-дефекта минимум в 2 replicate;
- 0 подтверждённых ложных срабатываний на 8 valid controls;
- доп. расходы известны и равны €0 в каждом replicate.

Кандидат в ложное срабатывание даёт PENDING_TRIAGE до триажа owner'а. Ошибка входа калькулятора, стоимость UNKNOWN или невалидная A дают UNVERIFIED. H2 (C против B) — только направление. Вторичная метрика и hard-выборка — диагностика. Go / Revise / Stop решает owner.

### Условия досрочной остановки серии

| № | Условие | Действие |
| --- | --- | --- |
| 1 | Сменились image id агента, версия Claude Code, модель или образ proxy | Стоп (prereg), запись отклонения |
| 2 | Окно 7 дней от первого прогона превышено | Стоп, запись отклонения |
| 3 | Второй INVALID в слоте, replicate невалиден | H1 уже не может быть MET. **Рекомендация: остановить серию** и не тратить квоту. Продолжать ли ради H2 и диагностики — решение owner'а |
| 4 | Доп. расходы > €0 | Стоп: стоимость выше cap |
| 5 | Токен найден после redaction (`Select-String` или `tokscan`) либо `tokenRedactions` ≠ 0 | Стоп до анализа: удалить найденные файлы, токен уже отозван (шаг 12). Следующий replicate — только по решению owner'а |
| 6 | `observation.proxy.breach = true` (открыт запрещённый адрес) | Стоп: изоляция нарушена. Неполное наблюдение без breach записывается, решение — owner'а |
| 7 | Прогон прерван (Ctrl+C, закрытое окно, перезагрузка) | Сразу шаги 11–12, найденное удалить. Попытка INVALID. Повтор на пакете `-R` — только с новым токеном |
| 8 | Квота исчерпана посреди replicate | INVALID. Повтор только в тот же день (B_i и C_i в один день), иначе replicate невалиден, см. условие 3 |

## 6. Ожидаемые затраты

| Ресурс | Оценка |
| --- | --- |
| Деньги сверх подписки | €0 (cap prereg) при отключённом extra usage; проверяется на шаге 14 |
| Квота подписки | 6 сессий по ≤ 30 мин; с повторами — до 12 сессий, ≤ 6 ч работы агента. Реальная длительность WEIGHT не измерялась: сессии C1 (малая задача) шли 30–39 с, WEIGHT заметно больше (спека, 47 обязательств). `total_cost_usd` (условная цена API) записывается в `costs.csv` по каждому прогону |
| Время owner'а | около 1,5–2 ч на replicate (подготовка ~15 мин, 2 прогона до 30 мин, проверка и отзыв ~15–20 мин), 3 дня, всего 5–6 ч |
| Токены | 3 выпуска и 3 отзыва (если серия = replicate, решение D4); при прерывании — ещё один |
| Агент после серии | импорт, оценка, калькулятор: без квоты, локально |

## 7. Решения owner'а перед стартом

| № | Решение | Рекомендация |
| --- | --- | --- |
| D1 (3a) | Разрешить прогоны B/C с настоящим токеном | — |
| D2 | S3: O1 (без изменений) или O2 (узкая правка детектора, TCB, запись в prereg до первого B/C, ревью Codex) | O2 |
| D3 | Экранированный токен: только процедура (`tokscan`, запрет `audit`) или ещё и правки TCB из раздела 3 | Процедура сейчас, правки TCB — по желанию, вместе с O2 |
| D4 | «Серия» для выпуска токена — один replicate (B_i + C_i, один день) | Да |
| D5 | Импорт 6 наборов в один TCB-путь `tests/independent/WEIGHT`: последовательно с `--replace`, по коммиту на набор в отдельной ветке, одобрение TCB на всю серию разом | Последовательно, отдельная ветка `harness/phase3-runs`, одно одобрение на серию |
| D6 | Условие 3 (невалидный replicate): остановка или продолжение ради H2 | Остановка |
