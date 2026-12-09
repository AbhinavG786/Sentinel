import { db } from "@shared/utils";

class AuditService {
  getAuditLogs = async (filters: {
    entity_type?: string;
    action?: string;
    start?: Date;
    end?: Date;
    page?: number;
    limit?: number;
  }) => {
    const { entity_type, action, start, end, page = 1, limit = 10 } = filters;
    const safePage = Math.max(1, Math.floor(Number(page) || 1));
    const safeLimit = Math.max(1, Math.floor(Number(limit) || 10));
    const offset = (safePage - 1) * safeLimit;

    let query = db("audit_logs").orderBy("created_at", "desc");

    if (entity_type) {
      query = query.where("entity_type", entity_type);
    }
    if (action) {
      query = query.where("action", action);
    }
    if (start) query = query.where("audit_logs.created_at", ">=", start);
    if (end) query = query.where("audit_logs.created_at", "<", end);

    const totalQuery = query.clone().clearSelect().clearOrder().count("* as total").first();
    const rowsQuery = query
      .leftJoin("users", "audit_logs.user_id", "users.id")
      .clearOrder().orderBy("audit_logs.created_at", "desc")
      .offset(offset).limit(safeLimit)
      .select("audit_logs.*", "users.name as user_name");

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

  getAuditLogsByEntity = async (entityId: string) => {
    return db("audit_logs")
      .leftJoin("users", "audit_logs.user_id", "users.id")
      .where("entity_id", entityId)
      .orderBy("audit_logs.created_at", "asc")
      .select("audit_logs.*", "users.name as user_name");
  };
}

export default new AuditService();
