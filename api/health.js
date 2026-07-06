import { runHandler } from "../lib/http.js";

export default async function handler(req, res) {
  await runHandler(req, res, async () => {
    res.status(200).json({ ok: true });
  });
}
