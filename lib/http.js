import { GameError } from "./game.js";

export function withCors(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
}

export function handleOptions(req, res) {
  if (req.method === "OPTIONS") {
    withCors(res);
    res.status(204).end();
    return true;
  }
  return false;
}

export async function runHandler(req, res, fn) {
  withCors(res);

  if (handleOptions(req, res)) {
    return;
  }

  try {
    await fn();
  } catch (error) {
    if (error instanceof GameError) {
      res.status(error.status).json({ ok: false, error: error.message });
      return;
    }

    console.error(error);
    res.status(500).json({ ok: false, error: "Ошибка сервера" });
  }
}
