## Webdom report status correction

The WebDOM direct adapter remains pending. Existing indexed NFT listings can still produce webdom positions. A pending adapter now appears as a coverage limitation, not as a failed request. Actual source errors and interrupted checks retain the failure warning; a report with limited coverage remains partial. Both rich and plain report formats apply this distinction, including previously saved reports. Verification uses synthetic fixtures without live wallet scans.

## Beta 0.13 — compact reports and instant project selection

- Display preserves a supplied mainnet friendly address (EQ/UQ). Domain input displays the domain and its resolved friendly wallet address. Canonical raw addresses remain internal.
- Preferred selector: a self-contained Telegram HTML widget inside the private chat. All eighteen projects are visible without pagination. Selection changes are local only. Start submits one validated bit mask bound to the saved chat/session; no per-toggle D1 writes or blockchain requests. Empty masks, unknown bits, mismatched users and stale sessions are rejected. No wallet connection or signature is requested.
- A complete native two-column button list remains available through “Обычный список” and automatically when Telegram rejects widgets. Native buttons retain Telegram's callback round-trip; only the widget provides local selection.
- Widget queries are authenticated by the normal Telegram webhook secret and private-chat sender identity. Start persists the job and enqueues source work before acknowledging success. Repeated deliveries resume the same job. No background widget polling.
- Reports contain only asset/pool name, available quantity, essential debt/unlock information and an allowlisted marketplace/protocol link. Internal source/receipt/owner/API descriptions remain in stored diagnostics, not public reports or legacy detail buttons.
- Getgems and MarketApp item links use friendly NFT addresses. Fragment supports known username/number paths. JVault uses its named pool route and STON.fi LP uses its pool route. Otherwise links use a verified official app entry point. No Tonviewer fallback is used for managing assets.
- Added user-specified flags: MarketApp #006, webdom via WEB3 #168, Tonstakers #025, Bemo #026, Hipo #196, KTON #028, MyTonWallet #012. RAFF artwork comes from the owner's RAFF repository, not a placeholder emoji number. Widget artwork is a tiny offline static sprite. Native buttons/rich reports use real custom emoji where an ID exists; RAFF's animated report flag still needs a Telegram custom-emoji ID.
- Verification uses mocked provider/Telegram calls and offline rendering. No live wallet scan or index refresh is required for this update.

## Language onboarding quota handling

Language buttons use standard 🇷🇺 / 🇬🇧 emoji. If D1 rejects a data write because of its daily quota, an interactive update now sends a localized limit notice and is acknowledged rather than silently failing through immediate retries. The language is not represented as saved when storage rejected it. Persisted scan jobs remain recoverable by the watchdog. Deployment performs one labelled source-cache write probe (nonblocking) to distinguish schema migration success from actual data-write availability.

## Beta 0.12 — minimalist navigation

Production now uses per-search service selection instead of a fixed test group.

- First contact: explicitly choose Russian or English. `/language` changes it later.
- Wallet/DNS validation precedes service selection. Invalid/nonexistent addresses and provider failures are distinct. Zero balance is not a rejection criterion.
- Eighteen existing service adapters, six per page. Selection starts empty; all/clear, previous/next page and different wallet controls. Search requires at least one service. Stale session callbacks and duplicate deliveries cannot toggle another session or start the same search twice.
- Shared NFT/jetton reads run once. Unselected adapters are skipped before requests; results and coverage are filtered to selected services. Existing adapter coverage limits remain unchanged.
- Progress has no cancellation button. Queue stages and a minute watchdog enforce a ten-minute overall deadline, preserving partial results. Platform outages may delay delivery beyond this deadline.
- Completion sends a **new** `sendRichMessage` report with closed `<details>` project blocks and compact two-column tables. Empty projects are hidden; incomplete sources remain visible. Eight positions per initial project block; the rest are accessible with paginated project details. No results are discarded by pagination.
- If Telegram rejects rich messages, the bot sends a normal HTML report with project detail buttons. Network/429/server errors are retried through the queue, not mistaken for unsupported formatting.
- Known TONecoFlags ordinals: Getgems #007, Fragment #005, STON.fi #019, DeDust #020, EVAA #030, JVault #167. Deployment resolves one-based set positions through `getStickerSet`; unknown projects stay undecorated. No generic project placeholders. Telegram emoji entitlement still depends on bot/account settings; rejected emoji decoration is removed without blocking navigation/report delivery. The ordinal mapping must be visually checked if the emoji set is reordered.
- `chat_preferences` stores language and the current selector session (one row per chat). New selections/reset do not automatically launch scans. Cooldown applies only to confirmed starts.
- Management links are allowlisted protocol links. Getgems NFTs and recognizable Fragment usernames have item links; other services use official application entry points or an explicitly labelled contract explorer. Do not present an application home page as a verified position deep link.
- Tests use a local SQLite-backed D1 adapter and mocked Telegram/provider responses. Real Telegram rendering and a live source scan still need verification after D1 quota is available.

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

Оптимизация очереди: одна доставка выполняет до трёх лёгких этапов, с сохранением состояния после группы. Следующий этап не начинается, если группа уже заняла 8 секунд; отдельный сетевой запрос может завершиться позже этой границы. SDK JVault и проверки контрактов остаются отдельными заданиями. Общий тайм-аут 10 минут и восстановление по сохранённому состоянию сохранены. Повторная доставка после сбоя может повторить чтение последних этапов. Экономия операций зависит от маршрута поиска и проверяется на реальном тарифе после сброса квоты.

D1 Free: 100 000 строк записи в сутки на аккаунт; не запускать полное обновление индекса при каждом деплое.

Режим поэтапной проверки: `ACTIVE_SCAN_MODE` в `scan-stages.mjs` сейчас равен `lending-1`. Coffin.Meme: основной пул coffin-v1-mainnet, детерминированный пользовательский контракт, проверка владельца и кода; баланс и долг оцениваются по principal и ставкам мастер-контракта с учётом начисления. GiftCredit: два production GLP master GRAM/USDT, без alfa. Affluent: десять известных vault masters из официальных API, суммы в долях, не базовом активе. Внутренние балансы, прямые Affluent lending markets и незавершённые заявки не покрыты. `liquid-staking-2` — KTON, Whales Liquid, MyTonWallet Staked; `liquid-staking` — Tonstakers, Bemo, Hipo и поддерживаемые квитанции; `marketplaces` — MarketApp и Fragment; `full` — все реализованные адаптеры. Режим фиксируется в каждом задании и отчёте.

Beta 0.8: поиск аренды MarketApp отключён, workflow индекса аренды удалён; существующие таблицы D1 не удаляются. Продажи MarketApp определяются по TonAPI sale.owner, текущему NFT owner и известному адресу marketplace; продажи Fragment — по данным TonAPI. Дополнительно до 24 принадлежащих кошельку NFT двух коллекций Telegram проверяются по известным хешам TeleMint, текущему владельцу и состоянию аукциона. Платный каталог MarketApp не используется; нераспознанные продажи и другие версии не покрыты. Новый API-ключ не требуется.

Beta 0.6: индекс Ton Raffles (публичные пары владелец/токен) обновляется только ежедневно отдельным GitHub Actions workflow. После первого заполнения сохраняются только добавленные и удалённые пары, неизменившиеся строки не перезаписываются. Время последнего успешного обновления хранится отдельно; при неполном снимке или неожиданном сокращении каталога обновление останавливается. Контракты lock v2 (до 24 токенов и до 16 контрактов) подтверждаются getter-методами владельца, jetton wallet и фактического остатка; claimable и другие версии пока не покрыты. JVault legacy проверяет принадлежащие кошельку NFT с двумя хешами кода, скомпилированными из открытых исходников fixed/floating (версии 1002/2002), затем проверяет активность, владельца и коллекцию. Охват ограничен этими хешами и NFT в результатах поиска. Известный положительный lock проверен на mainnet; реальный положительный legacy-контракт пока не подтверждён. Отчёт помечает ошибки и возраст индекса.

Beta 0.5: STON.fi wallet farms сообщает NFT-позиции, которые сопоставляются с текущими NFT владельца. LP и награды пока показываются в минимальных единицах. DeDust pending deposits: поиск по распознанным пулам из положительных балансов и старых LP с нулевым балансом; до 8 пулов. Адрес депозита рассчитывается официальной фабрикой, затем проверяются текущий статус, владелец, фабрика, пул и ненулевые балансы. Депозиты в пулах, где LP никогда не выпускались пользователю, пока не охвачены. Никто не подписывает транзакций.

Beta 0.4: положительные jetton-балансы читаются по 50, затем мастер-контракты проверяются пакетами по 20 через TonAPI accounts bulk. LP-позиция учитывается только при активном контракте с распознанным интерфейсом STON.fi или DeDust и jetton_master. Названия токенов сами по себе не подтверждают принадлежность к DEX. Неподдерживаемые реализации пулов, фарминг, незавершённые депозиты и оценка доли резервов пока не покрыты. Результат 0 означает отсутствие обнаруженных LP в проверенных балансах, а не отсутствие всех DeFi-позиций.

Beta 0.3: прогресс обновляется после этапов примерно раз в 15 секунд; отмена относится к конкретному поиску. Через 10 минут проверка завершает текущий этап и выдаёт частичный отчёт. Cron раз в минуту восстанавливает потерянные задания очереди и завершает просроченные; при сбоях Cloudflare/Telegram дедлайн не гарантирует мгновенную доставку. Каталог JVault кешируется на час после полного чтения, пользовательские позиции по-прежнему читаются с блокчейна. Первый поиск без кеша может быть медленным. Повторный поиск использует общий каталог, не чужие позиции.

Workers Free имеет ограничение CPU и внешних запросов. Beta 0.2 разбивает поиск на отдельные задания очереди с состоянием в D1: NFT по 20 на страницу (до 2000), DeFi assets, jettons, каталог JVault по 10 пулов и отдельная проверка каждого найденного пула v2 (до 24) по receipt-токенам. Для JVault можно добавить необязательный secret TONCENTER_API_KEY. Старые версии и позиции без receipt пока не покрыты; STON.fi/DeDust остаются в исходном Node-движке. Покрытие остальных площадок явно обозначено. Тесты не доказывают производительность на реальном бесплатном тарифе: необходим smoke test после развёртывания. При ошибках API результат не трактуется как отсутствие активов. Сохранённые адреса и последний отчёт хранятся по chat_id, только личный чат. Один поиск в минуту на чат; активная проверка блокирует новую до 10 минут. Очередь обрабатывается последовательно. Не обещаем безлимитное обслуживание.

## Документация

- https://developers.cloudflare.com/workers/platform/limits/
- https://developers.cloudflare.com/queues/platform/pricing/
- https://developers.cloudflare.com/d1/get-started/
- https://core.telegram.org/bots/api#setwebhook


Navigation uses one persisted screen per chat (`navigation`). Text screens are edited; widgets and unavailable messages are replaced, then the previous navigation screen is deleted where Telegram permits. Completed scan reports are independent new messages and are never deleted by navigation. Report details/history use the navigation screen. No wallet scans or index refreshes are required to deploy this change.
