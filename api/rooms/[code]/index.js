import { getRoomState } from "../../../lib/game.js";
import { runHandler } from "../../../lib/http.js";

export default async function handler(req, res) {
  await runHandler(req, res, async () => {
    if (req.method !== "GET") {
      res.status(405).json({ ok: false, error: "Method not allowed" });
      return;
    }

    const { code, playerId } = req.query;
    const state = await getRoomState(code, playerId);

    res.status(200).json({ ok: true, state });
  });
}
