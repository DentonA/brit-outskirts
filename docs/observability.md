# Диагностика браузерных проверок

Выполни `npm run verify`. Последний прогон Chromium доступен в `test-results/quality.json`. Отчёт содержит время завершения, статус, длительности, размер HTML и короткие ID сценариев. Для разбора ошибки смотри trace и скриншот в test-results. Они не отправляются в Grafana. Метрики показывают время тестов, включая ожидание движения героя. Они не измеряют FPS или удержание игроков.

## Локальный API для агента

В первом терминале выполни `npm run qa:serve`. Сервис слушает только 127.0.0.1. Запрос [GET /v1/quality](http://127.0.0.1:9464/v1/quality) читает текущий отчёт с диска. До завершения первого прогона или при ошибке формата вернётся 503. Проверяй finishedAt и список cases, поскольку локальный запуск может охватывать только часть тестов.

[OpenAPI](openapi.json) генерируется из Zod командой `npm run qa:openapi`. После изменения контракта обнови потребителя и прогони `npm run test:contracts` с установленными в qa зависимостями. Оба состояния проверяются на локальных портах без Pact Broker.

## Необязательный стенд

Второй терминал в корне проекта, Docker Compose v2

```sh
docker compose -f observability/compose.yaml up -d --wait
npm run qa:observe
```

[Открыть Grafana](http://127.0.0.1:3000/d/brit-quality). Выбери диапазон, включающий finishedAt. Панели показывают результат, размер файла, длительности и события сценариев. Каждый вызов qa:observe отправляет один отчёт по OTLP/HTTP на 127.0.0.1:4318. Повторный экспорт может продублировать логи. В игру экспортёр не включён.

- PromQL для размера сборки за последние 6 часов — `last_over_time(brit_bundle_bytes[6h])`.
- LogQL для сбоя загрузки — `{service_name="brit-quality"} |= "SAVE-01 failed"`.
- При 503 проверь `test-results/quality.json`. При отказе подключения проверь порт 9464 и `docker compose -f observability/compose.yaml ps`.
- Останови API через Ctrl+C. Стенд одноразовый, команда `docker compose -f observability/compose.yaml down` удаляет контейнер с локальной историей.

[Образ Grafana LGTM](https://github.com/grafana/docker-otel-lgtm/tree/v0.43.0) · [Протокол OTLP](https://opentelemetry.io/docs/specs/otlp/)
