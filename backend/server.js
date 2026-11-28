import "dotenv/config";
import express from "express";
import cors from "cors";
import { classifyPermission } from "./classifier.js";

const app = express();
const PORT = process.env.PORT || 4000;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "0.0.0.0", "::1"]);

// In-memory TTL cache: key -> { data, expiresAt }
const classifyCache = new Map();

app.use(cors());
app.use(express.json());

app.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});

app.post("/api/classify", async (req, res) => {
  try {
    const { domain, path = "/", requestedApi, lastClickedText = "" } = req.body || {};

    if (!domain || !requestedApi) {
      return res.status(400).json({
        error: "Missing required fields: domain and requestedApi are required."
      });
    }

    const normalizedDomain = String(domain).trim().toLowerCase();
    const isLocal = LOCAL_HOSTS.has(normalizedDomain);
    const cacheKey = `${normalizedDomain}|${path}|${requestedApi}|${lastClickedText}`;

    if (!isLocal) {
      const cachedEntry = classifyCache.get(cacheKey);
      if (cachedEntry && cachedEntry.expiresAt > Date.now()) {
        return res.json({ ...cachedEntry.data, cached: true });
      }
      if (cachedEntry) {
        classifyCache.delete(cacheKey);
      }
    }

    const result = await classifyPermission(req.body);

    if (!isLocal) {
      classifyCache.set(cacheKey, {
        data: result,
        expiresAt: Date.now() + CACHE_TTL_MS
      });
    }

    return res.json({ ...result, cached: false });
  } catch (err) {
    console.error("[PermissionGuard:Backend] /api/classify error:", err);
    return res.status(500).json({
      error: err?.message || "Internal classification error"
    });
  }
});

app.listen(PORT, () => {
  console.log(`[PermissionGuard:Backend] Listening on http://localhost:${PORT}`);
});
