# Инвентаризация · Phase 0

Снимок `main` на 538ed12 (Merge PR #2), Windows 11 и Node 24.21.0 / npm 11.19.0. Дата: 2026-12-16. Сырые логи остались вне репозитория. Ниже приведены только факты, подтверждённые запуском или чтением кода.

## Команды и runner'ы

| Команда | Что исполняет | Факт прогона |
| --- | --- | --- |
| `npm test` | `node --import tsx --test` по `tests/*.test.ts`. Подкаталоги не входят. Reporters: `spec` и `scripts/rule-reporter.ts` → `.node-rules.txt` | 31 тест, 31 pass. Для сравнения: Explore-оценка была 27 |
| `npm run test:browser` | Playwright, только Chromium, reporter `scripts/reporter.ts` → `test-results/quality.json` | 6 passed, ~20–22 с |
| `npm run evidence` | `scripts/rules.ts → evidence()`: строки `docs/prd.md` ↔ passed ID | «Passed acceptance rules: 13» |
| `npm run test:contracts` | Pact в `qa/` | 1 тест (QA-03) pass |
| `npm run probe` | 5 подмен в `.probe-*` | 5/5 detected |
| `npm run harness` | verify + contracts + probe | 3/3 EXIT 0, 45–49 с |
| `npm run test:mutation` | Stryker 10.1.1, vitest-runner, 24 файла, 8617 мутантов | **Падает на dry run на этой машине**, см. baseline.md |

## Трассировка правил

- `rule-reporter` записывает только `test:pass` без skip и todo. Fail, cancelled и отсутствующие тесты не фиксируются никак.
- В spec-выводе node:test `test.todo(name)` показывается как `✔ … # TODO`. `rule-reporter` такой тест отбрасывает корректно, но парсер, который смотрит только на ✔, засчитает его как pass. Проверено canary.
- `checkRules` требует ≥1 passed ID на каждую PRD-строку соответствующего уровня. Манифеста ожидаемых тестов нет, поэтому удаление одного из двух тестов WEIGHT-01 не обнаружится.

## node:test ↔ Vitest (мутационный набор)

- `vitest.mutation.config.ts` подменяет `node:test` на `tests/mutation/node-test.ts` (`export { test as default } from "vitest"`).
- На 5 файлах (game, weight, economy, dungeon, save) найдено одинаково: 25 тестов, имена совпадают побайтно, все pass в обоих runner'ах.
- Canary (fail, pass, skip, todo): Vitest-alias различает все четыре статуса, при fail exit 1.
- Ограничение: alias экспортирует только `test`. `describe`, hooks, `t.test` и TestContext API под Vitest не поддержаны. Сейчас они нигде не используются.

## Окружение и репозиторий

- На Windows `core.autocrlf=true`, `.gitattributes` нет. `vite build` даёт `dist/index.html`, который отличается от закоммиченного **только концами строк** (`git diff --ignore-cr-at-eol` пуст). CI на Linux сверяет байты, поэтому локальная проверка «build == committed» на Windows даёт ложное расхождение.
- `npm ci` (npm 11) не запускает install-скрипты, например postinstall у esbuild. Сборка и тесты при этом работают.
- Глобальные hooks Claude Code пишут `logs/*.json` и `.claude/data/sessions/*.json` в текущий каталог. Этот путь не относится к проекту. Он не в `.gitignore` и является примером unknown path для классификатора TCB.
- Docker Desktop установлен (client 29.2.1), демон не запущен.
- `gh` не установлен. Тариф, видимость репозитория, rulesets и статус CI на GitHub из этой сессии **не проверены**.
- На `main` есть только один workflow, `quality.yml`.
- CodeQL и security canary живут лишь в несмерженной ветке `harness/codeql` (3 коммита: 43fae33, 148fd4d, 0ee861f):
  - `codeql.yml` там использует теги `@v6`/`@v4` без SHA;
  - `security-canary.yml` содержит только `permissions: {}`, без `on:`/`jobs:`. Выглядит как невалидный workflow, на GitHub не проверено.
- Судьбу этой ветки решает owner.
