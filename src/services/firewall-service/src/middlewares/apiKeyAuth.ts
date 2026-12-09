import type { RequestHandler } from "express";
import { db } from "@shared/utils";

export const validateApiKey: RequestHandler = async (req, res, next) => {
  const apiKey = req.get("X-API-Key");
  if (!apiKey) {
    res.status(401).json({ error: "Missing X-API-Key header" });
    return;
  }

  try {
    const project = await db("projects").select("id").where({ api_key: apiKey }).first();
    if (!project) {
      res.status(403).json({ error: "Invalid API key" });
      return;
    }
    res.locals.projectId = project.id;
    next();
  } catch {
    console.error("API key lookup failed");
    res.status(500).json({ error: "Internal validation error" });
  }
};
