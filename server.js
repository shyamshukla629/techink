const express = require("express");
const { MongoClient, ObjectId } = require("mongodb");
const app = express();
app.use(express.json({ limit: "32kb" }));
app.use(express.static("public"));

const MAX_TITLE = 200;
const MAX_BODY = 10000;
const RETRY_MS = 5000;
const PING_TIMEOUT_MS = 2000;
const DB_UNAVAILABLE = "Database unavailable";

const uri = process.env.MONGODB_URI;
let db = null, col = null, dbError = uri ? "connecting" : "MONGODB_URI is not set";

function connect() {
  new MongoClient(uri, { serverSelectionTimeoutMS: 8000 }).connect()
    .then(c => { db = c.db(); col = db.collection("posts"); dbError = null; console.log("mongo connected"); })
    .catch(e => {
      dbError = DB_UNAVAILABLE;
      console.error("mongo connect failed, retrying:", e.message);
      setTimeout(connect, RETRY_MS);
    });
}
if (uri) connect();

const withTimeout = (promise, ms) =>
  Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), ms))]);

const guard = (req, res, next) => col ? next() : res.status(503).json({ error: dbError });

app.get("/api/status", async (_, res) => {
  if (!db) return res.json({ connected: false, error: dbError });
  try {
    await withTimeout(db.command({ ping: 1 }), PING_TIMEOUT_MS);
    res.json({ connected: true, error: null });
  } catch {
    res.json({ connected: false, error: DB_UNAVAILABLE });
  }
});

app.get("/api/posts", guard, async (_, res) => {
  res.json(await col.find().sort({ _id: -1 }).limit(100).toArray());
});

app.post("/api/posts", guard, async (req, res) => {
  const { title, body } = req.body || {};
  if (typeof title !== "string" || !title.trim()) return res.status(400).json({ error: "Title is required" });
  if (title.trim().length > MAX_TITLE) return res.status(400).json({ error: `Title must be ${MAX_TITLE} characters or fewer` });
  if (body != null && typeof body !== "string") return res.status(400).json({ error: "Body must be text" });
  const cleanBody = (body || "").trim();
  if (cleanBody.length > MAX_BODY) return res.status(400).json({ error: `Body must be ${MAX_BODY} characters or fewer` });
  const r = await col.insertOne({ title: title.trim(), body: cleanBody, createdAt: new Date() });
  res.status(201).json({ _id: r.insertedId });
});

app.delete("/api/posts/:id", guard, async (req, res) => {
  if (!ObjectId.isValid(req.params.id) || String(new ObjectId(req.params.id)) !== req.params.id.toLowerCase()) {
    return res.status(400).json({ error: "Invalid post id" });
  }
  const r = await col.deleteOne({ _id: new ObjectId(req.params.id) });
  if (r.deletedCount === 0) return res.status(404).json({ error: "Post not found" });
  res.json({ ok: true });
});

app.use("/api", (_, res) => res.status(404).json({ error: "Not found" }));

// Express's default handler returns an HTML page with the stack trace outside production.
app.use((err, req, res, _next) => {
  if (err.type === "entity.parse.failed") return res.status(400).json({ error: "Invalid JSON" });
  if (err.type === "entity.too.large") return res.status(413).json({ error: "Request too large" });
  console.error(err);
  const isDbError = /^Mongo/.test(err.name || "");
  res.status(isDbError ? 503 : 500).json({ error: isDbError ? DB_UNAVAILABLE : "Internal server error" });
});

app.listen(process.env.PORT || 8080, "0.0.0.0");
