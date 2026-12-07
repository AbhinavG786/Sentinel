import { db } from "@shared/utils";

class PolicyLogsService {
  getPolicyLogs = async (filters: {
    policy_id?: string;
    action_taken?: string;
    incident_id?: string;
    page?: number;
    limit?: number;
  }) => {
    const { policy_id, action_taken, incident_id, page = 1, limit = 10 } = filters;
    const safePage = Math.max(1, Math.floor(Number(page) || 1));
    const safeLimit = Math.max(1, Math.floor(Number(limit) || 10));
    const offset = (safePage - 1) * safeLimit;

    let query = db("policy_logs")
      .leftJoin("knowledge_policies", "policy_logs.policy_id", "knowledge_policies.id")
      .leftJoin("incidents", "policy_logs.temp_id", "incidents.temp_id")
      .select(
        "policy_logs.*",
        "knowledge_policies.name as policy_name",
        "knowledge_policies.description as policy_description",
        db.raw("COALESCE(policy_logs.incident_id, incidents.id) as incident_id"),
        "incidents.trace_id"
      )
      .orderBy("policy_logs.created_at", "desc");

    if (policy_id) {
      query = query.where("policy_logs.policy_id", policy_id);
    }
    if (action_taken) {
      query = query.where("policy_logs.action_taken", action_taken);
    }
    if (incident_id) {
      query = query.where((where) => {
        where.where("policy_logs.incident_id", incident_id)
          .orWhere((unlinked) => unlinked.whereNull("policy_logs.incident_id").where("incidents.id", incident_id));
      });
    }

    const totalQuery = query.clone().clearSelect().clearOrder().count("* as total").first();
    const rowsQuery = query.offset(offset).limit(safeLimit);

    const [totalResult, logs] = await Promise.all([totalQuery, rowsQuery]);
    const total = Number(totalResult?.total || 0);

    return {
      data: logs,
      pagination: {
        total,
        page: safePage,
        limit: safeLimit,
        totalPages: Math.ceil(total / safeLimit),
      },
    };
  };
}

export default new PolicyLogsService();
