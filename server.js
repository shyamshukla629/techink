const express = require("express");
const { MongoClient, ObjectId } = require("mongodb");
const app = express();
app.use(express.json());
app.use(express.static("public"));
const uri = process.env.MONGODB_URI;
let col = null, dbError = uri ? "connecting" : "MONGODB_URI is not set";
if (uri) {
  new MongoClient(uri, { serverSelectionTimeoutMS: 8000 }).connect()
    .then(c => { col = c.db().collection("posts"); dbError = null; console.log("mongo connected"); })
    .catch(e => { dbError = e.message; console.error(e.message); });
}
const guard = (req, res, next) => col ? next() : res.status(503).json({ error: dbError });
app.get("/api/status", (_, res) => res.json({ connected: !!col, error: dbError }));
app.get("/api/posts", guard, async (_, res) => res.json(await col.find().sort({ _id: -1 }).toArray()));
app.post("/api/posts", guard, async (req, res) => {
  const { title, body } = req.body || {};
  if (!title) return res.status(400).json({ error: "title required" });
  const r = await col.insertOne({ title, body: body || "", createdAt: new Date() });
  res.json({ _id: r.insertedId });
});
app.delete("/api/posts/:id", guard, async (req, res) => {
  await col.deleteOne({ _id: new ObjectId(req.params.id) }); res.json({ ok: true });
});
app.listen(process.env.PORT || 8080, "0.0.0.0");
