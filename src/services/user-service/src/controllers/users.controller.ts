import { Request, Response } from "express";
import UserService from "../helpers/users.helpers";
import { User } from "../helpers/users.helpers";
import { generateToken,comparePasswords,hashPassword } from "../utils/auth";

class UserController {
  register = async (req: Request, res: Response) => {
    const { name, email, password } = req.body;
    if (!name || !email || !password) {
      return res
        .status(400)
        .json({ error: "Name, email and password are required" });
    }
    try {
      const hashedPassword = await hashPassword(password);
      const user = await UserService.createUser({
        name,
        email,
        password_hash: hashedPassword,
      });
      const token = generateToken({ id: user.id, role: user.role });
      res.status(201).json({ message: "User created successfully", user, token });
    } catch (error) {
      console.error("Error creating user:", error);
      res.status(500).json({ error: "Internal Server Error" });
    }
  };

  login = async (req: Request, res: Response) => {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ error: "Email and password are required" });
    }
    try {
      const user = await UserService.getUserByEmail(email);
      if (!user) {
        return res.status(401).json({ error: "Invalid email or password" });
      }
      const isValidPassword = await comparePasswords(password, user.password_hash);
      if (!isValidPassword) {
        return res.status(401).json({ error: "Invalid email or password" });
      }
      const token = generateToken({ id: user.id, role: user.role });
      const { id, name, role, created_at, updated_at } = user;
      res.status(200).json({
        message: "Login successful",
        token,
        user: { id, name, email: user.email, role, created_at, updated_at },
      });
    } catch (error) {
      console.error("Error logging in:", error);
      res.status(500).json({ error: "Internal Server Error" });
    }
  }

  getAllUsers = async (req: Request, res: Response) => {
    try {
      const users: User[] = await UserService.fetchAllUsers();
      res.status(200).json(users);
    } catch (error) {
      console.error("Error fetching users:", error);
      res.status(500).json({ error: "Internal Server Error" });
    }
  };

  getUserById = async (req: Request, res: Response) => {
    const { id } = req.params;
    if(!id){
      return res.status(400).json({ error: "User ID is required" });
    }
    try {
      const user: User | undefined = await UserService.getUserById(id);
      if (!user) {
        return res.status(404).json({ error: "User not found" });
      }
      res.status(200).json(user);
    } catch (error) {
      console.error("Error fetching user:", error);
      res.status(500).json({ error: "Internal Server Error" });
    }
  };

  updateUser = async (req: Request, res: Response) => {
    const { id } = req.params;
    const { name, email, password } = req.body;
    if (!id) {
      return res.status(400).json({ error: "User ID is required" });
    }
    try {
      const updates: Partial<User> = {};
      if (name !== undefined) {
        if (typeof name !== "string" || !name.trim()) {
          return res.status(400).json({ error: "Name is required" });
        }
        updates.name = name.trim();
      }
      if (email !== undefined) {
        if (typeof email !== "string" || !email.trim()) {
          return res.status(400).json({ error: "Email is required" });
        }
        updates.email = email.trim();
      }
      if (password !== undefined) {
        if (typeof password !== "string" || password.length < 8) {
          return res.status(400).json({ error: "Password must be at least 8 characters" });
        }
        updates.password_hash = await hashPassword(password);
      }
      const updatedUser: User | undefined = await UserService.updateUser(id, updates);
      if (!updatedUser) {
        return res.status(404).json({ error: "User not found" });
      }
      res.status(200).json({ message: "User updated successfully", updatedUser });
    } catch (error) {
      console.error("Error updating user:", error);
      res.status(500).json({ error: "Internal Server Error" });
    }
  }

  deleteUser = async (req: Request, res: Response) => {
    const { id } = req.params;
    if (!id) {
      return res.status(400).json({ error: "User ID is required" });
    }
    try {
      const deletedCount = await UserService.deleteUser(id);
      if (deletedCount === 0) {
        return res.status(404).json({ error: "User not found" });
      }
      res.status(200).json({ message: "User deleted successfully" });
    } catch (error) {
      console.error("Error deleting user:", error);
      res.status(500).json({ error: "Internal Server Error" });
    }
  }
}

export default new UserController();
