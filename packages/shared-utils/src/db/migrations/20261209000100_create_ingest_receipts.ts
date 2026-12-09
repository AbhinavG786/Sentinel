import type { Knex } from "knex";

export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable("ingest_receipts", (table) => {
    table.uuid("project_id").notNullable().references("id").inTable("projects").onDelete("CASCADE");
    table.uuid("delivery_id").notNullable();
    table.uuid("temp_id").notNullable().unique().defaultTo(knex.raw("gen_random_uuid()"));
    table.string("payload_digest", 64).notNullable();
    table.jsonb("topic_messages");
    table.timestamp("accepted_at", { useTz: true });
    table.primary(["project_id", "delivery_id"]);
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTable("ingest_receipts");
}
