# TON Scout v0.1 — технический прототип

Облачная beta: [настройка Cloudflare Workers](CLOUDFLARE.md). Отдельный режим с webhook, D1 и очередью; покрытие пока ограничено NFT и DeFi.

Telegram: https://t.me/TonScoutBot

## Запуск

Node.js 24+. `npm ci`, затем `npm test`. Прямой поиск: `npm run scan -- 1613.ton`.
Для Telegram скопировать `.env.example` в `.env` и заполнить BOT_TOKEN локально или в секретах хостинга. Не публиковать токен. `npm start` запускает long polling; нужен постоянно работающий Node.js процесс, а не GitHub Actions или обычный статический сайт. Если у бота уже установлен webhook, сначала согласовать его отключение. Для сохранённых кошельков нужен постоянный диск (STATE_FILE, по умолчанию wallets.json).

## Реализовано

- TonAPI: DNS, косвенное владение NFT (включая распознанные продажи Getgems / WebDOM), DeFi assets, jetton balances.
- STON.fi / DeDust: сверка положительного баланса LP по адресу jetton-master с каталогом пулов. Не проверяет фарминг и незавершённый депозит.
- JVault SDK: выборочная проверка staking-v2 по receipt-токенам и JVAULT_POOLS (список адресов через запятую); до 12 пулов за проверку. Не полный поиск, не охватывает legacy и позиции без receipt. Ошибки выводятся отдельно.
- Telegram: нативные HTML-сообщения, цветные inline-кнопки, динамический прогресс, список позиций с пагинацией, повтор, сохранённые адреса, последний отчёт в памяти. Только личные чаты; никаких транзакций.

## Ограничения и следующий этап

Отчёт не является полной инвентаризацией. Статус `partial` означает ограниченный охват, `error` — ошибка источника, `pending` — адаптер не реализован. Не обещаем возврат средств. Долги выводятся отдельно от активов; оценки стоимости пока не рассчитываются. Данные сторонних API необходимо сверять с текущим контрактом перед любым действием.

Далее: полный индекс JVault (в том числе старые версии), Ton Raffles, MarketApp аренда, прямой WebDOM, STON.fi farms/rewards/referral vaults, DeDust pending deposits. Затем Rich Messages с таблицами и fallback, локализация, уведомления с согласия пользователя, экспорт, настройки и устойчивое хранилище. Бот пока не развёрнут; тесты ядра не равнозначны тесту реального Telegram-интерфейса.

## Источники

- https://docs.tonapi.io/tonapi/rest-api/accounts
- https://github.com/tonkeeper/opentonapi/blob/master/api/openapi.yml
- https://docs.ston.fi/developer-section/dex/api/reference
- https://hub.dedust.io/sdk/v2/guides/liquidity-provisioning/
- https://github.com/JVault-app/jvault-sdk
- https://core.telegram.org/bots/api
