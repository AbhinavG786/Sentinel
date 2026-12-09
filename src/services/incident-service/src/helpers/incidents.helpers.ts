import { db } from "@shared/utils";

export interface Incident {
  id?: string;
  temp_id: string;
  trace_id: string;
  source: string;
  sanitized_snippet: string;
  title: string;
  description: string;
  severity: "low" | "medium" | "high" | "critical";
  reported_by?: string;
  assigned_to?: string;
  team_id?: string;
  ai_summary?: any;
  status: "open" | "in_progress" | "resolved" | "closed";
  created_at?: Date;
  updated_at?: Date;
}

class IncidentService {
  createIncident = (incident: Incident, actorId?: string) => db.transaction(async (trx) => {
    const [newIncident] = await trx("incidents").insert(incident).returning("*");
    await trx("audit_logs").insert({
      action: "incident_created", entity_type: "incident", entity_id: newIncident.id, user_id: actorId ?? null,
    });
    return newIncident;
  });

  fetchAllIncidents = async () => {
    const incidents = await db("incidents")
      .select("*")
      .orderBy("created_at", "desc");
    return incidents;
  };

  getIncidentById = async (id: string) => {
    const incident = await db("incidents").select("*").where({ id }).first();
    return incident;
  };

  updateIncident = (id: string, updates: Partial<Incident>, actorId?: string) => db.transaction(async (trx) => {
    const existing = await trx("incidents").select("status").where({ id }).forUpdate().first();
    if (!existing) return undefined;
    const [updatedIncident] = await trx("incidents")
      .where({ id })
      .update({ ...updates, updated_at: db.fn.now() })
      .returning("*");
    const statusChanged = existing.status !== updatedIncident.status;
    await trx("audit_logs").insert({
      action: statusChanged ? "status_changed" : "incident_updated",
      entity_type: "incident", entity_id: id, user_id: actorId ?? null,
      details: statusChanged ? { from: existing.status, to: updatedIncident.status } : { fields: Object.keys(updates) },
    });
    return updatedIncident;
  });

  deleteIncident = async (id: string) => {
    return await db("incidents").where({ id }).del();
  };

  getFilteredIncidents = async (filters: {
    status?: string;
    severity?: string;
    reported_by?: string;
    search?: string;
    start?: Date;
    end?: Date;
    page?: number;
    limit?: number;
  }) => {
    const {
      status,
      severity,
      reported_by,
      search,
      start,
      end,
      page = 1,
      limit = 10,
    } = filters;
    try {
      const safePage = Math.max(1, Math.floor(Number(page) || 1));
      const safeLimit = Math.max(1, Math.floor(Number(limit) || 10));
      const offset = (safePage - 1) * safeLimit;
      let query = db("incidents");
      if (typeof status === "string" && status) {
        query = query.whereIn("status", status.split(","));
      }
      if (typeof severity === "string" && severity) {
        query = query.whereIn("severity", severity.split(","));
      }
      if (start) query = query.where("created_at", ">=", start);
      if (end) query = query.where("created_at", "<", end);
      if (reported_by) {
        query = query.andWhere("reported_by", reported_by);
      }
      const term = typeof search === "string" ? search.trim() : "";
      if (term) {
        const pattern = `%${term.replace(/[\\%_]/g, "\\$&")}%`;
        query = query.andWhere((qb) => {
          qb.whereILike("title", pattern)
            .orWhereILike("description", pattern)
            .orWhereILike("source", pattern)
            .orWhereILike("trace_id", pattern)
            .orWhereILike("sanitized_snippet", pattern)
            .orWhereRaw("id::text ILIKE ?", [pattern]);
        });
      }

      const totalQuery = query.clone().count("* as total").first();
      const rowsQuery = query.clone().orderBy("created_at", "desc").offset(offset).limit(safeLimit).select("*");

      const [totalResult, incidents] = await Promise.all([
        totalQuery,
        rowsQuery,
      ]);
      const total = Number(totalResult?.total || 0);
      return {
        data: incidents,
        pagination: {
          total,
          page: safePage,
          limit: safeLimit,
          totalPages: Math.ceil(total / safeLimit),
        },
      };
    } catch (error) {
      console.error("Error fetching filtered incidents:", error);
      throw new Error("Failed to fetch filtered incidents");
    }
  };
}
export default new IncidentService();
