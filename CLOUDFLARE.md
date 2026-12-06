# TON Scout — Cloudflare Free (beta)

На GitHub находится код. В Cloudflare Worker принимает HTTPS webhook, очередь обрабатывает обновления, D1 сохраняет отчёты и кошельки. GitHub Actions выполняет тесты и ручное развёртывание. Не запускайте одновременно Node long polling и webhook.

## Первоначальная настройка (однократно)

С компьютера: Node.js 24+, клонировать репозиторий, `npm ci`, `npx wrangler login`.

1. `npx wrangler d1 create ton-scout` — скопировать ID базы.
2. `npx wrangler queues create ton-scout-updates` — создать очередь.
3. В GitHub Settings → Environments создать `production`. Добавить variable `CF_D1_DATABASE_ID`, secrets `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `BOT_TOKEN`, `WEBHOOK_SECRET` и опционально `TONAPI_KEY`. Токен Cloudflare должен иметь права на Workers, D1, Queues и доступ к нужному аккаунту. Не помещать секреты в исходники.
4. `WEBHOOK_SECRET` — отдельная случайная строка из допустимых Telegram символов (например, `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`).
5. Запустить вручную Actions → Deploy TON Scout to Cloudflare. Проверить результат и адрес Worker; `/health` должен ответить JSON. Webhook пока не установлен.
6. Локально заполнить `.env` (не коммитить) ключами BOT_TOKEN, WEBHOOK_SECRET и WORKER_URL — HTTPS адрес развёрнутого Worker. Запустить `node --env-file=.env webhook.mjs`. Это переключит способ получения обновлений на webhook. Проверить `/start` в @TonScoutBot.

## Ограничения beta

Beta 0.3: прогресс обновляется после этапов примерно раз в 15 секунд; отмена относится к конкретному поиску. Через 5 минут проверка завершает текущий этап и выдаёт частичный отчёт. Cron раз в минуту восстанавливает потерянные задания очереди и завершает просроченные; при сбоях Cloudflare/Telegram дедлайн не гарантирует мгновенную доставку. Каталог JVault кешируется на час после полного чтения, пользовательские позиции по-прежнему читаются с блокчейна. Первый поиск без кеша может быть медленным. Повторный поиск использует общий каталог, не чужие позиции.

Workers Free имеет ограничение CPU и внешних запросов. Beta 0.2 разбивает поиск на отдельные задания очереди с состоянием в D1: NFT по 20 на страницу (до 2000), DeFi assets, jettons, каталог JVault по 10 пулов и отдельная проверка каждого найденного пула v2 (до 24) по receipt-токенам. Для JVault можно добавить необязательный secret TONCENTER_API_KEY. Старые версии и позиции без receipt пока не покрыты; STON.fi/DeDust остаются в исходном Node-движке. Покрытие остальных площадок явно обозначено. Тесты не доказывают производительность на реальном бесплатном тарифе: необходим smoke test после развёртывания. При ошибках API результат не трактуется как отсутствие активов. Сохранённые адреса и последний отчёт хранятся по chat_id, только личный чат. Один поиск в минуту на чат; активная проверка блокирует новую до 10 минут. Очередь обрабатывается последовательно. Не обещаем безлимитное обслуживание.

## Документация

- https://developers.cloudflare.com/workers/platform/limits/
- https://developers.cloudflare.com/queues/platform/pricing/
- https://developers.cloudflare.com/d1/get-started/
- https://core.telegram.org/bots/api#setwebhook
