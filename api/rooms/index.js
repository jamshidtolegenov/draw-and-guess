import { createRoom, getRoomState } from "../../lib/game.js";
import { runHandler } from "../../lib/http.js";

export default async function handler(req, res) {
  await runHandler(req, res, async () => {
    if (req.method !== "POST") {
      res.status(405).json({ ok: false, error: "Method not allowed" });
      return;
    }

    const { nickname, totalRounds, roundTime } = req.body ?? {};
    const { room, player } = await createRoom({ nickname, totalRounds, roundTime });
    const state = await getRoomState(room.code, player.id);

    res.status(200).json({ ok: true, roomCode: room.code, playerId: player.id, state });
  });
}
