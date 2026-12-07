import usersController from "../controllers/users.controller";
import { Router } from "express";
import { authenticate, authorize, type AuthRequest } from "@shared/utils";
import type { RequestHandler } from "express";

const selfOrAdmin: RequestHandler = (req: AuthRequest, res, next) => {
  if (req.user?.id === req.params.id || req.user?.role === "admin") {
    return next();
  }
  res.status(403).json({ error: "Forbidden: only your own profile can be accessed" });
};

const router = Router();
router.post("/register",usersController.register)
router.post("/login",usersController.login)
router.get("/", authenticate, authorize("admin"), usersController.getAllUsers);
router.get("/:id", authenticate, selfOrAdmin, usersController.getUserById);
router.patch("/:id", authenticate, selfOrAdmin, usersController.updateUser);
router.delete("/:id", authenticate, selfOrAdmin, usersController.deleteUser);
export default router;
