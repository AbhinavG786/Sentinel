import { Request, Response, Router } from "express";
import axios from "axios";
import { authenticate } from "@shared/utils";
import { SERVICES } from "../utils/serviceRegistry";

const router = Router();

// Proxy all project-related requests to the user service
router.use(authenticate, async (req: Request, res: Response) => {
  res.set("Cache-Control", "no-store");
  try {
    const target = `${SERVICES.users}/projects${req.url}`;
    const { host, "content-length": _, ...cleanHeaders } = req.headers;
    const response = await axios({
      method: req.method as any,
      url: target,
      data: req.body,
      headers: { ...cleanHeaders },
    });
    if (response.status === 204) return res.status(204).end();
    res.status(response.status).json(response.data);
  } catch (error: any) {
    console.error("Projects proxy error:", error.message);
    res.status(error.response?.status || 500).json({
      error: "Error forwarding request to projects service",
    });
  }
});

export default router;
