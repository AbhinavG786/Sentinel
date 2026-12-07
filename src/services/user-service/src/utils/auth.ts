import jwt from "jsonwebtoken";
import bcrypt from "bcrypt";
import { getJwtSecret } from "@shared/utils";

export const generateToken = (payload: any) => {
  return jwt.sign(payload, getJwtSecret(), { expiresIn: "7d", algorithm: "HS256" });
};

export const hashPassword = async (password: string) => {
  const salt = await bcrypt.genSalt(10);
  return bcrypt.hash(password, salt);
};

export const comparePasswords = async (plain: string, hash: string) => {
  return bcrypt.compare(plain, hash);
};
