import type { Knex } from "knex";

export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable("policy_logs", (table) => {
    table.uuid("temp_id").index();
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.alterTable("policy_logs", (table) => {
    table.dropColumn("temp_id");
  });
}
