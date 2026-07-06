import { getLeaderboardEntries } from "../lib/game.js";
import { runHandler } from "../lib/http.js";

export default async function handler(req, res) {
  await runHandler(req, res, async () => {
    const leaderboard = await getLeaderboardEntries();
    res.status(200).json({ ok: true, leaderboard });
  });
}
