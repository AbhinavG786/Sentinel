import axios from "axios";
import { Router } from "express";
import { authenticate } from "@shared/utils";
import { SERVICES } from "../utils/serviceRegistry";

const router = Router();
router.use(authenticate, async (req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    const response = await axios({
      method: req.method,
      url: `${SERVICES.users}/teams${req.url}`,
      data: req.body,
      headers: { Authorization: req.get("Authorization") },
      validateStatus: (status) => status < 500,
    });
    if (response.status === 204) return res.status(204).end();
    res.status(response.status).json(response.data);
  } catch {
    res.status(502).json({ error: "Team service unavailable" });
  }
});

export default router;
