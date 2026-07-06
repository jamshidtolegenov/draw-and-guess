import { getRoomState, joinRoom } from "../../../lib/game.js";
import { runHandler } from "../../../lib/http.js";

export default async function handler(req, res) {
  await runHandler(req, res, async () => {
    if (req.method !== "POST") {
      res.status(405).json({ ok: false, error: "Method not allowed" });
      return;
    }

    const { code } = req.query;
    const { nickname, playerId } = req.body ?? {};
    const { room, player } = await joinRoom({ code, nickname, playerId });
    const state = await getRoomState(room.code, player.id);

    res.status(200).json({ ok: true, roomCode: room.code, playerId: player.id, state });
  });
}
