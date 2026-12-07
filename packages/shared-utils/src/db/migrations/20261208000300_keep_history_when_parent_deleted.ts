import type { Knex } from "knex";

const references = [
  { table: "alerts", column: "incident_id", parent: "incidents" },
  { table: "policy_logs", column: "incident_id", parent: "incidents" },
  { table: "policy_logs", column: "policy_id", parent: "knowledge_policies" },
];

async function setDeleteAction(knex: Knex, action: "SET NULL" | "NO ACTION") {
  for (const { table, column, parent } of references) {
    const constraint = `${table}_${column}_fkey`;
    await knex.schema.alterTable(table, (schema) => {
      schema.dropForeign([column], constraint);
    });
    await knex.schema.alterTable(table, (schema) => {
      schema.foreign(column, constraint).references("id").inTable(parent).onDelete(action);
    });
  }
}

export async function up(knex: Knex): Promise<void> {
  await setDeleteAction(knex, "SET NULL");
}

export async function down(knex: Knex): Promise<void> {
  await setDeleteAction(knex, "NO ACTION");
}
