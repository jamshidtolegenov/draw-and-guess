import { saveDrawing } from "../../../lib/game.js";
import { runHandler } from "../../../lib/http.js";

export default async function handler(req, res) {
  await runHandler(req, res, async () => {
    if (req.method !== "POST") {
      res.status(405).json({ ok: false, error: "Method not allowed" });
      return;
    }

    const { code } = req.query;
    const { playerId, drawing } = req.body ?? {};
    const state = await saveDrawing({ code, playerId, drawing });

    res.status(200).json({ ok: true, state });
  });
}
