# Draw & Guess (Vercel edition)

Онлайн игра "Рисуй и угадывай" для двух игроков, целиком развёрнутая на **Vercel**:

- **Frontend** — React (JavaScript) + Vite + `@vitejs/plugin-react-swc` + обычный CSS.
- **Backend** — serverless-функции Vercel (`/api/*`, Node.js, JavaScript).
- **Хранилище** — [Upstash Redis](https://upstash.com) (REST API, бесплатный тариф), вместо PostgreSQL и вместо in-memory хранилища — так состояние комнат переживает "холодный старт" любой из serverless-функций.

## Структура проекта

```
├── api/                      # serverless-функции (каждый файл = отдельный endpoint)
│   ├── health.js
│   ├── leaderboard.js
│   └── rooms/
│       ├── index.js          # POST   /api/rooms            — создать комнату
│       └── [code]/
│           ├── index.js      # GET    /api/rooms/:code       — состояние комнаты
│           ├── join.js       # POST   /api/rooms/:code/join  — подключиться
│           ├── chat.js       # POST   /api/rooms/:code/chat  — отправить ответ/сообщение
│           ├── drawing.js    # POST   /api/rooms/:code/drawing — сохранить рисунок
│           └── next.js       # POST   /api/rooms/:code/next  — следующий раунд
├── lib/
│   ├── game.js                # вся игровая логика (async, читает/пишет в Redis)
│   ├── redis.js                # клиент Upstash Redis
│   └── http.js                  # общие CORS/обработка ошибок для функций
├── src/                      # React-приложение (тот же UI, что и раньше)
│   ├── App.jsx
│   ├── App.css
│   ├── index.css
│   └── api.js
├── index.html
├── vite.config.js
├── vercel.json
└── package.json
```

## Деплой на Vercel

### 1. Создайте Redis-базу (Upstash)

Самый простой способ — прямо из Vercel:

1. Откройте ваш проект на [vercel.com](https://vercel.com) → вкладка **Storage**.
2. Нажмите **Create Database** → выберите **Upstash** → **Redis**.
3. Подключите её к проекту — Vercel сам добавит переменные окружения
   `UPSTASH_REDIS_REST_URL` и `UPSTASH_REDIS_REST_TOKEN` во все окружения (Production/Preview/Development).

(Альтернатива: зарегистрироваться на upstash.com напрямую, создать Redis-базу и вручную скопировать `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` в Vercel → Settings → Environment Variables.)

### 2. Задеплойте проект

```bash
npm i -g vercel   # если ещё не установлен
vercel             # первый деплой, ответьте на вопросы CLI
vercel --prod      # деплой в продакшн
```

Либо просто импортируйте репозиторий на vercel.com — Vercel сам распознает Vite-проект и папку `api/`, дополнительная настройка build command/output не нужна (уже прописана в `vercel.json`).

### 3. Готово

После деплоя откройте выданный Vercel URL. Чтобы сыграть вдвоём — откройте вторую вкладку/браузер, создайте комнату в первой и подключитесь по коду во второй.

## Локальная разработка

Нужен глобально установленный Vercel CLI (**важно: не добавляйте `vercel` в зависимости самого проекта** — это ломает билд на платформе Vercel) и Redis-база (см. шаг 1 выше).

```bash
npm i -g vercel                     # если ещё не установлен глобально
npm install
cp .env.local.example .env.local   # впишите UPSTASH_REDIS_REST_URL и UPSTASH_REDIS_REST_TOKEN
npm run dev                         # это alias для `vercel dev`
```

`vercel dev` поднимает и фронтенд (Vite), и `/api/*` функции на одном порту (обычно `http://localhost:3000`) — прокси настраивать не нужно.

## Почему Upstash, а не in-memory

Serverless-функции Vercel не гарантируют, что два запроса подряд попадут в один и тот же процесс — обычное `Map` в памяти между вызовами не переживает. Upstash Redis работает через REST API (без постоянного соединения), поэтому отлично подходит для serverless и бесплатен для такого объёма трафика.

Комнаты хранятся с TTL 6 часов (обновляется при каждом действии) — старые/заброшенные комнаты сами исчезают. Лидерборд хранится в Redis-хэше и не имеет TTL.

Чтобы избежать гонок при одновременных запросах (например, оба игрока жмут "подключиться" одновременно), используется простая распределённая блокировка на основе `SET NX PX` — см. `withRoomLock` в `lib/game.js`.

## Важные отличия от предыдущей версии

- Убран отдельный Express-сервер — вся API-логика теперь в `/api/*` как serverless-функции Vercel.
- Хранилище — Upstash Redis вместо in-memory `Map` (переживает холодные старты и множественные инстансы функций).
- Фронтенд не изменился визуально и функционально — те же экраны, canvas, чат, таймер, лидерборд.
