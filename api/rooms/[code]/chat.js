import { submitGuess } from "../../../lib/game.js";
import { runHandler } from "../../../lib/http.js";

export default async function handler(req, res) {
  await runHandler(req, res, async () => {
    if (req.method !== "POST") {
      res.status(405).json({ ok: false, error: "Method not allowed" });
      return;
    }

    const { code } = req.query;
    const { playerId, body } = req.body ?? {};
    const state = await submitGuess({ code, playerId, body });

    res.status(200).json({ ok: true, state });
  });
}
