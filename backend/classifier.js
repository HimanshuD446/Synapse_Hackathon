import { GoogleGenAI } from "@google/genai";

const VALID_CATEGORIES = new Set([
  "News/Blog",
  "E-Commerce",
  "Communication",
  "Maps/Delivery",
  "Productivity",
  "Social Media",
  "Entertainment",
  "Finance/Banking",
  "Developer/Tools",
  "Unknown"
]);

const VALID_VERDICTS = new Map([
  ["expected", "Expected"],
  ["conditional", "Conditional"],
  ["excessive", "Excessive"]
]);

function normalizeCategory(value) {
  if (typeof value !== "string") return "Unknown";
  const trimmed = value.trim();
  return VALID_CATEGORIES.has(trimmed) ? trimmed : "Unknown";
}

function normalizeVerdict(value) {
  if (typeof value !== "string") return "Conditional";
  return VALID_VERDICTS.get(value.trim().toLowerCase()) || "Conditional";
}

function normalizeConfidence(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0.5;
  return Math.max(0, Math.min(1, num));
}

function normalizeReason(value) {
  if (typeof value !== "string" || !value.trim()) {
    return "Classified based on page context and requested API.";
  }
  const clean = value.trim().replace(/\s+/g, " ");
  return clean.length > 140 ? `${clean.slice(0, 137)}...` : clean;
}

/**
 * Uses Gemini 2.5 Flash to semantically evaluate whether a permission request
 * is genuinely needed for the specific page and user action.
 */
export async function classifyPermission(payload) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === "your_gemini_api_key_here") {
    throw new Error("GEMINI_API_KEY is not configured.");
  }

  const {
    domain = "",
    path = "/",
    title = "",
    description = "",
    headings = [],
    lastClickedText = "",
    requestedApi = "",
    isThirdParty = false,
    hasUserGesture = false
  } = payload || {};

  const ai = new GoogleGenAI({ apiKey });

  const prompt = `You are a browser security and privacy auditor.
Evaluate whether the requested browser permission is genuinely needed for THIS SPECIFIC PAGE and user action.

Context:
- Domain: ${domain}
- Path: ${path}
- Page Title: ${title}
- Meta Description: ${description}
- Headings: ${JSON.stringify(headings)}
- Last Clicked UI Element: ${lastClickedText || "(none)"}
- Requested API: ${requestedApi}
- Initiated by 3rd-Party Script: ${Boolean(isThirdParty)}
- Triggered by User Gesture: ${Boolean(hasUserGesture)}

Allowed categories:
"News/Blog", "E-Commerce", "Communication", "Maps/Delivery", "Productivity", "Social Media", "Entertainment", "Finance/Banking", "Developer/Tools", "Unknown"

Verdict definitions:
- "Expected": Clearly needed for the core feature of this specific page/action (e.g., camera for virtual try-on or video call, location for store locator/delivery map).
- "Conditional": Ambiguous or optional depending on user intent (e.g., notifications on an e-commerce store, clipboard paste helper).
- "Excessive": Unnecessary, suspicious, or mismatched with this page's purpose (e.g., camera on a checkout form or news article).

Return strictly a JSON object with this exact schema:
{
  "category": "One of the 10 categories above",
  "verdict": "Expected" | "Conditional" | "Excessive",
  "confidence": 0.0,
  "reason": "One concise sentence (max 140 chars) explaining why."
}`;

  const response = await ai.models.generateContent({
    model: "gemini-2.5-flash",
    contents: prompt,
    config: {
      responseMimeType: "application/json",
      temperature: 0.1
    }
  });

  const rawText = (response.text || "").trim();
  const jsonText = rawText
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/```\s*$/i, "")
    .trim();

  let parsed;
  try {
    parsed = JSON.parse(jsonText);
  } catch (err) {
    throw new Error(`Invalid JSON returned by classifier: ${err.message}`);
  }

  return {
    category: normalizeCategory(parsed?.category),
    verdict: normalizeVerdict(parsed?.verdict),
    confidence: normalizeConfidence(parsed?.confidence),
    reason: normalizeReason(parsed?.reason)
  };
}
