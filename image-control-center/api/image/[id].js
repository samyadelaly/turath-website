import { handle } from "../../lib/handler.js";

export default async function imagePreview(req, res) {
  try {
    await handle(req, res);
  } catch (error) {
    if (!res.headersSent) {
      res.writeHead(500, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff"
      });
      res.end(JSON.stringify({ ok: false, error: "Unexpected image preview server error." }));
    } else {
      res.end();
    }
  }
}
