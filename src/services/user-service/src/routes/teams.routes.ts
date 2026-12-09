import { Router, type RequestHandler } from "express";
import { authenticate, authorize, db, type AuthRequest } from "@shared/utils";

const router = Router();
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
router.use(authenticate);

router.get("/", (async (req: AuthRequest, res) => {
  const visibleTeams = db("teams").select("id", "name", "description").orderBy("name");
  if (req.user.role !== "admin") {
    visibleTeams.whereIn("id", db("team_members").select("team_id").where("user_id", req.user.id));
  }
  const teams = await visibleTeams;
  const members = await db("team_members")
    .join("users", "team_members.user_id", "users.id")
    .whereIn("team_id", teams.map((team) => team.id))
    .select("team_id", "users.id", "users.name", "users.email", "role_in_team")
    .orderBy("users.name");
  const byTeam = new Map<string, typeof members>();
  for (const member of members) {
    const group = byTeam.get(member.team_id) ?? [];
    group.push(member);
    byTeam.set(member.team_id, group);
  }
  res.json(teams.map((team) => ({ ...team, members: byTeam.get(team.id) ?? [] })));
}) as RequestHandler);

router.post("/", authorize("admin"), (async (req: AuthRequest, res) => {
  const { name, description } = req.body ?? {};
  if (typeof name !== "string" || !name.trim() || name.trim().length > 255 ||
    (description !== undefined && (typeof description !== "string" || description.length > 1000))) {
    return res.status(400).json({ error: "Enter a team name and a description of at most 1000 characters" });
  }
  const team = await db.transaction(async (trx) => {
    const [created] = await trx("teams").insert({ name: name.trim(), description: description?.trim() || null })
      .onConflict("name").ignore().returning("id");
    if (!created) return undefined;
    await trx("team_members").insert({ team_id: created.id, user_id: req.user.id, role_in_team: "owner" });
    return created;
  });
  if (!team) return res.status(409).json({ error: "A team already uses this name" });
  res.status(201).json(team);
}) as RequestHandler);

router.put("/:teamId/members", authorize("admin"), async (req, res) => {
  const { teamId } = req.params;
  const { email, role } = req.body ?? {};
  if (!uuid.test(teamId) || typeof email !== "string" || !email.trim() || !["member", "owner"].includes(role)) {
    return res.status(400).json({ error: "A team, member email, and valid team role are required" });
  }
  const [team, user] = await Promise.all([
    db("teams").select("id").where({ id: teamId }).first(),
    db("users").select("id").where({ email: email.trim() }).first(),
  ]);
  if (!team || !user) return res.status(404).json({ error: "Team or account not found" });

  await db("team_members").insert({ team_id: teamId, user_id: user.id, role_in_team: role })
    .onConflict(["team_id", "user_id"]).merge(["role_in_team"]);
  res.sendStatus(204);
});

router.delete("/:teamId/members/:userId", authorize("admin"), async (req, res) => {
  const { teamId, userId } = req.params;
  if (!uuid.test(teamId) || !uuid.test(userId)) return res.status(400).json({ error: "Invalid team or member ID" });
  await db("team_members").where({ team_id: teamId, user_id: userId }).del();
  res.sendStatus(204);
});

export default router;
