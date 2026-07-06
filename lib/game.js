import { randomUUID } from "node:crypto";
import { getRedis } from "./redis.js";

const WORDS = [
  "КОШКА",
  "СОБАКА",
  "ДОМ",
  "ЯБЛОКО",
  "МАШИНА",
  "СОЛНЦЕ",
  "РАКЕТА",
  "ЦВЕТОК",
  "КНИГА",
  "РЫБА",
  "МОСТ",
  "ЧАЙНИК",
  "ГИТАРА",
  "САМОЛЕТ",
  "ДЕРЕВО",
  "ЛАМПА",
  "МЕДВЕДЬ",
  "КАРАНДАШ",
  "ПЛАНШЕТ",
  "ТЕЛЕФОН",
  "ГЛОБУС",
  "ПИЦЦА",
  "КОРАБЛЬ",
  "ВЕЛОСИПЕД",
];

const ROOM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const ALLOWED_ROUNDS = new Set([3, 5, 7, 10]);
const ALLOWED_TIMES = new Set([30, 60, 90, 120]);
const ROOM_TTL_SECONDS = 60 * 60 * 6; // rooms expire after 6h of inactivity
const LEADERBOARD_KEY = "draw-guess:leaderboard";

export class GameError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = "GameError";
    this.status = status;
  }
}

function roomKey(code) {
  return `draw-guess:room:${code}`;
}

function lockKey(code) {
  return `draw-guess:lock:${code}`;
}

function sleep(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

// Simple distributed lock so two simultaneous requests for the same room
// (e.g. both players joining at once) don't race on the read-modify-write.
async function withRoomLock(code, fn) {
  const redis = getRedis();
  const token = randomUUID();
  const key = lockKey(code);
  let acquired = false;

  for (let attempt = 0; attempt < 25; attempt += 1) {
    const result = await redis.set(key, token, { nx: true, px: 4000 });
    if (result === "OK" || result === true) {
      acquired = true;
      break;
    }
    await sleep(80);
  }

  if (!acquired) {
    throw new GameError("Комната сейчас занята, попробуйте еще раз", 409);
  }

  try {
    return await fn();
  } finally {
    const current = await redis.get(key);
    if (current === token) {
      await redis.del(key);
    }
  }
}

async function loadRoom(code) {
  const redis = getRedis();
  const raw = await redis.get(roomKey(code));

  if (!raw) {
    return null;
  }

  // The Upstash SDK auto-deserializes JSON values, but tolerate a raw string too.
  return typeof raw === "string" ? JSON.parse(raw) : raw;
}

async function saveRoom(room) {
  const redis = getRedis();
  await redis.set(roomKey(room.code), JSON.stringify(room), { ex: ROOM_TTL_SECONDS });
  return room;
}

export function sanitizeNickname(value) {
  const nickname = typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
  return nickname.slice(0, 24) || "Игрок";
}

export function sanitizeCode(value) {
  return typeof value === "string" ? value.trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8) : "";
}

function normalizeSetting(value, allowed, fallback) {
  const numeric = typeof value === "number" ? value : Number(value);
  return allowed.has(numeric) ? numeric : fallback;
}

function generateRoomCode() {
  let code = "";
  for (let index = 0; index < 6; index += 1) {
    code += ROOM_CODE_ALPHABET[Math.floor(Math.random() * ROOM_CODE_ALPHABET.length)];
  }
  return code;
}

function getPlayers(room) {
  return [...room.players].sort((a, b) => a.seat - b.seat || a.createdAt - b.createdAt);
}

function getMessages(room) {
  return room.messages.slice(-40);
}

function touchPlayer(room, playerId) {
  const player = room.players.find((item) => item.id === playerId);
  if (player) {
    player.lastSeenAt = Date.now();
  }
}

function addMessage(room, playerId, author, body, type) {
  room.messages.push({
    id: randomUUID(),
    playerId,
    author,
    body,
    type,
    createdAt: Date.now(),
  });
  room.messages = room.messages.slice(-60);
}

function addSystemMessage(room, body) {
  addMessage(room, null, "Draw & Guess", body, "system");
}

function beginRound(room, roomPlayers, nextRound, drawerIndex) {
  const artist = roomPlayers[drawerIndex % Math.max(roomPlayers.length, 1)];
  if (!artist) {
    return room;
  }

  const word = WORDS[Math.floor(Math.random() * WORDS.length)];
  const startsAt = Date.now() + 3000;

  room.status = "countdown";
  room.round = nextRound;
  room.currentWord = word;
  room.artistPlayerId = artist.id;
  room.drawerIndex = drawerIndex;
  room.roundStartedAt = startsAt;
  room.lastStrokeAt = null;
  room.drawingData = JSON.stringify({ strokes: [], version: Date.now() });
  room.updatedAt = Date.now();

  addSystemMessage(room, `Раунд ${nextRound}: ${artist.nickname} рисует. Начало через 3 секунды.`);
  return room;
}

function transitionRoom(room) {
  const now = Date.now();

  if (room.status === "countdown" && room.roundStartedAt && room.roundStartedAt <= now) {
    room.status = "playing";
    room.updatedAt = Date.now();
    return room;
  }

  if (room.status === "playing" && getTimeLeft(room, now) <= 0) {
    room.status = "round_end";
    room.updatedAt = Date.now();
    addSystemMessage(room, `Время вышло. Слово было: ${room.currentWord ?? "неизвестно"}`);
    return room;
  }

  return room;
}

async function finishGame(room, roomPlayers) {
  const winner = getWinner(roomPlayers.map(toPublicPlayer));
  room.status = "finished";
  room.winnerPlayerId = winner?.id ?? null;
  room.updatedAt = Date.now();

  const redis = getRedis();

  for (const player of roomPlayers) {
    const existingRaw = await redis.hget(LEADERBOARD_KEY, player.nickname);
    const existing = existingRaw
      ? typeof existingRaw === "string"
        ? JSON.parse(existingRaw)
        : existingRaw
      : { nickname: player.nickname, wins: 0, games: 0, points: 0 };

    existing.games += 1;
    existing.wins += winner?.id === player.id ? 1 : 0;
    existing.points += player.score;

    await redis.hset(LEADERBOARD_KEY, { [player.nickname]: JSON.stringify(existing) });
  }

  if (winner) {
    addSystemMessage(room, `Победитель: ${winner.nickname} — ${winner.score} очков!`);
  } else {
    addSystemMessage(room, "Игра завершена ничьей!");
  }

  return room;
}

function getTimeLeft(room, now = Date.now()) {
  if (room.status !== "playing" || !room.roundStartedAt) {
    return room.roundTime;
  }

  const elapsed = Math.floor((now - room.roundStartedAt) / 1000);
  return Math.max(0, room.roundTime - elapsed);
}

function getCountdown(room, now = Date.now()) {
  if (room.status !== "countdown" || !room.roundStartedAt) {
    return 0;
  }

  return Math.max(0, Math.ceil((room.roundStartedAt - now) / 1000));
}

function maskWord(word) {
  return word.replace(/\S/g, "*");
}

function normalizeAnswer(value) {
  return value
    .trim()
    .toLocaleUpperCase("ru-RU")
    .replace(/Ё/g, "Е")
    .replace(/[^А-ЯA-Z0-9]/g, "");
}

function toPublicPlayer(player) {
  return {
    id: player.id,
    nickname: player.nickname,
    score: player.score,
    seat: player.seat,
    online: Date.now() - player.lastSeenAt < 15000,
  };
}

function toPublicMessage(message) {
  return {
    id: message.id,
    author: message.author,
    body: message.body,
    type: message.type,
    createdAt: new Date(message.createdAt).toISOString(),
  };
}

function getWinner(publicPlayers) {
  if (publicPlayers.length === 0) {
    return null;
  }

  const sorted = [...publicPlayers].sort((left, right) => right.score - left.score);
  return sorted[0] ?? null;
}

function validateDrawing(value) {
  const fallback = { strokes: [], version: Date.now() };

  if (!value || typeof value !== "object") {
    return fallback;
  }

  const strokes = Array.isArray(value.strokes) ? value.strokes.slice(-250) : [];

  return {
    version: typeof value.version === "number" ? value.version : Date.now(),
    strokes: strokes
      .map((stroke) => {
        if (!stroke || typeof stroke !== "object") {
          return null;
        }

        const points = Array.isArray(stroke.points) ? stroke.points.slice(-700) : [];

        return {
          points: points
            .map((point) => {
              if (!point || typeof point !== "object") {
                return null;
              }

              const x = Number(point.x);
              const y = Number(point.y);

              if (!Number.isFinite(x) || !Number.isFinite(y)) {
                return null;
              }

              return { x: Math.max(0, Math.min(1, x)), y: Math.max(0, Math.min(1, y)) };
            })
            .filter(Boolean),
          color: typeof stroke.color === "string" && /^#[0-9a-f]{6}$/i.test(stroke.color) ? stroke.color : "#111827",
          size: Math.max(2, Math.min(34, Number(stroke.size) || 5)),
          tool: stroke.tool === "eraser" ? "eraser" : "pen",
        };
      })
      .filter((stroke) => stroke !== null && stroke.points.length > 0),
  };
}

export async function createRoom({ nickname, totalRounds, roundTime }) {
  const cleanNickname = sanitizeNickname(nickname);
  const cleanTotalRounds = normalizeSetting(totalRounds, ALLOWED_ROUNDS, 5);
  const cleanRoundTime = normalizeSetting(roundTime, ALLOWED_TIMES, 60);
  const drawingData = JSON.stringify({ strokes: [], version: 1 });

  for (let attempt = 0; attempt < 8; attempt += 1) {
    const code = generateRoomCode();
    const existing = await loadRoom(code);
    if (existing) {
      continue;
    }

    const now = Date.now();
    const player = {
      id: randomUUID(),
      nickname: cleanNickname,
      score: 0,
      seat: 0,
      lastSeenAt: now,
      createdAt: now,
    };

    const room = {
      id: randomUUID(),
      code,
      status: "waiting",
      round: 0,
      totalRounds: cleanTotalRounds,
      roundTime: cleanRoundTime,
      currentWord: null,
      artistPlayerId: null,
      drawerIndex: 0,
      roundStartedAt: null,
      lastStrokeAt: null,
      drawingData,
      winnerPlayerId: null,
      createdAt: now,
      updatedAt: now,
      players: [player],
      messages: [],
    };

    addSystemMessage(room, `${cleanNickname} создал комнату ${code}`);
    await saveRoom(room);

    return { room, player };
  }

  throw new Error("Не удалось создать комнату");
}

export async function joinRoom({ code: codeInput, nickname, playerId }) {
  const code = sanitizeCode(codeInput);
  const cleanNickname = sanitizeNickname(nickname);

  if (!code) {
    throw new GameError("Введите код комнаты", 400);
  }

  return withRoomLock(code, async () => {
    let room = await loadRoom(code);
    if (!room) {
      throw new GameError("Комната не найдена", 404);
    }

    const existingPlayers = getPlayers(room);
    const requestedPlayerId = typeof playerId === "string" ? playerId : "";
    const returningPlayer = existingPlayers.find((player) => player.id === requestedPlayerId);

    if (returningPlayer) {
      touchPlayer(room, returningPlayer.id);
      room = transitionRoom(room);
      await saveRoom(room);
      return { room, player: returningPlayer };
    }

    if (existingPlayers.length >= 2) {
      throw new GameError("Комната уже заполнена", 409);
    }

    const player = {
      id: randomUUID(),
      nickname: cleanNickname,
      score: 0,
      seat: existingPlayers.length,
      lastSeenAt: Date.now(),
      createdAt: Date.now(),
    };

    room.players.push(player);
    addSystemMessage(room, `${cleanNickname} подключился к комнате`);

    const allPlayers = getPlayers(room);
    if (allPlayers.length === 2 && room.status === "waiting") {
      room = beginRound(room, allPlayers, 1, 0);
    }

    await saveRoom(room);
    return { room, player };
  });
}

export async function getRoomState(codeInput, playerIdInput) {
  const code = sanitizeCode(codeInput);
  if (!code) {
    throw new GameError("Введите код комнаты", 400);
  }

  const found = await loadRoom(code);
  if (!found) {
    throw new GameError("Комната не найдена", 404);
  }

  const playerId = typeof playerIdInput === "string" ? playerIdInput : "";
  let room = found;

  if (playerId) {
    touchPlayer(room, playerId);
  }

  room = transitionRoom(room);
  await saveRoom(room);

  const roomPlayers = getPlayers(room);
  const roomMessages = getMessages(room);
  const me = roomPlayers.find((player) => player.id === playerId) ?? null;
  const publicPlayers = roomPlayers.map(toPublicPlayer);
  const currentWord = room.currentWord ?? "";
  const isArtist = Boolean(me && room.artistPlayerId === me.id && room.status !== "finished");
  const now = Date.now();
  const winner = room.winnerPlayerId
    ? publicPlayers.find((player) => player.id === room.winnerPlayerId) ?? null
    : getWinner(publicPlayers);

  return {
    room: {
      id: room.id,
      code: room.code,
      status: room.status,
      round: room.round,
      totalRounds: room.totalRounds,
      roundTime: room.roundTime,
      maskedWord: maskWord(currentWord),
      word: isArtist || room.status === "round_end" || room.status === "finished" ? currentWord : null,
      timeLeft: getTimeLeft(room, now),
      countdown: getCountdown(room, now),
      drawingData: room.drawingData,
      drawingActive: Boolean(room.lastStrokeAt && now - room.lastStrokeAt < 2500),
    },
    me: me ? toPublicPlayer(me) : null,
    isArtist,
    players: publicPlayers,
    messages: roomMessages.map(toPublicMessage),
    winner,
  };
}

export async function submitGuess({ code: codeInput, playerId: playerIdInput, body: bodyInput }) {
  const code = sanitizeCode(codeInput);
  const playerId = typeof playerIdInput === "string" ? playerIdInput : "";
  const body = typeof bodyInput === "string" ? bodyInput.trim().slice(0, 80) : "";

  if (!body) {
    throw new GameError("Введите ответ", 400);
  }

  await withRoomLock(code, async () => {
    const found = await loadRoom(code);
    if (!found) {
      throw new GameError("Комната не найдена", 404);
    }

    let room = transitionRoom(found);
    const roomPlayers = getPlayers(room);
    const player = roomPlayers.find((item) => item.id === playerId);

    if (!player) {
      throw new GameError("Игрок не найден", 404);
    }

    if (room.status !== "playing" || !room.currentWord) {
      addMessage(room, player.id, player.nickname, body, "guess");
      await saveRoom(room);
      return;
    }

    const isCorrect = normalizeAnswer(body) === normalizeAnswer(room.currentWord);
    const isArtist = room.artistPlayerId === player.id;

    if (isCorrect && !isArtist) {
      const artist = roomPlayers.find((item) => item.id === room.artistPlayerId);
      player.score += 100;

      if (artist) {
        artist.score += 70;
      }

      room.status = "round_end";
      room.updatedAt = Date.now();
      addSystemMessage(room, `${player.nickname} угадал слово! +100, художник +70`);
    } else {
      addMessage(room, player.id, player.nickname, body, "guess");
    }

    await saveRoom(room);
  });

  return getRoomState(code, playerId);
}

export async function saveDrawing({ code: codeInput, playerId, drawing }) {
  const code = sanitizeCode(codeInput);

  await withRoomLock(code, async () => {
    const room = await loadRoom(code);
    if (!room) {
      throw new GameError("Комната не найдена", 404);
    }

    if (room.status !== "playing" && room.status !== "countdown") {
      return;
    }

    if (room.artistPlayerId !== playerId) {
      throw new GameError("Рисовать может только художник", 403);
    }

    const drawingData = validateDrawing(drawing);
    room.drawingData = JSON.stringify(drawingData);
    room.lastStrokeAt = Date.now();
    room.updatedAt = Date.now();

    await saveRoom(room);
  });

  return getRoomState(code, playerId);
}

export async function advanceRound({ code: codeInput, playerId }) {
  const code = sanitizeCode(codeInput);

  await withRoomLock(code, async () => {
    const found = await loadRoom(code);
    if (!found) {
      throw new GameError("Комната не найдена", 404);
    }

    let room = transitionRoom(found);
    const roomPlayers = getPlayers(room);
    const belongsToRoom = roomPlayers.some((player) => player.id === playerId);

    if (!belongsToRoom) {
      throw new GameError("Игрок не найден", 404);
    }

    if (room.status === "finished") {
      await saveRoom(room);
      return;
    }

    if (room.status !== "round_end" && room.status !== "waiting") {
      throw new GameError("Раунд еще не завершен", 409);
    }

    if (room.round >= room.totalRounds) {
      room = await finishGame(room, roomPlayers);
    } else {
      const nextDrawerIndex = roomPlayers.length > 0 ? (room.drawerIndex + 1) % roomPlayers.length : 0;
      room = beginRound(room, roomPlayers, room.round + 1, nextDrawerIndex);
    }

    await saveRoom(room);
  });

  return getRoomState(code, playerId);
}

export async function getLeaderboardEntries() {
  const redis = getRedis();
  const raw = await redis.hgetall(LEADERBOARD_KEY);

  if (!raw) {
    return [];
  }

  const rows = Object.values(raw)
    .map((value) => {
      try {
        return typeof value === "string" ? JSON.parse(value) : value;
      } catch {
        return null;
      }
    })
    .filter(Boolean)
    .sort((a, b) => b.wins - a.wins || b.points - a.points || a.nickname.localeCompare(b.nickname))
    .slice(0, 10);

  return rows.map((entry) => ({
    nickname: entry.nickname,
    wins: entry.wins,
    games: entry.games,
    points: entry.points,
    winRate: entry.games > 0 ? Math.round((entry.wins / entry.games) * 100) : 0,
  }));
}
