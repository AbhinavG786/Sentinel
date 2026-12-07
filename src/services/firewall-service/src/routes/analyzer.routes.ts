import { Router } from "express";
import { analyzeIncident } from "../ai/analyzer";
import { authenticate, db, sanitizeLogs } from "@shared/utils";

const router = Router();
router.post("/analyze", authenticate, async (req, res) => {
  const { incident } = req.body;
  if (typeof incident !== "string" || !incident.trim()) {
    return res.status(400).json({ error: "Incident text is required" });
  }
  try {
    const { sanitizedData } = await sanitizeLogs(db, incident);
    const result = await analyzeIncident(sanitizedData);
    res.json({ result });
  } catch (error: any) {
    res.status(500).json({ error: "AI analysis failed" });
  }
});

export default router;
