import type { Knex } from "knex";

export async function up(knex: Knex): Promise<void> {
  await knex.raw("ALTER TABLE incidents ALTER COLUMN trace_id TYPE text");
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw("ALTER TABLE incidents ALTER COLUMN trace_id TYPE uuid USING trace_id::uuid");
}
