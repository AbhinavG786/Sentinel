import { db } from "@shared/utils";
import { producer, consumer1,consumer2 } from "./kafka";
import {
  IncidentCreatedEvent,
  IncidentStoredEvent,
  IncidentAnalyzedEvent,
} from "@shared/utils";
import { v4 as uuidv4 } from "uuid";

export const startAIUpdateConsumer = async () => {
  await consumer2.subscribe({
    topic: "incident.analyzed",
  });
  console.log("Incident service now listening for AI results");

  await consumer2.run({
    eachMessage: async ({ message }) => {
      if (!message.value)
        return;
      const { incidentId, traceId, summary, root_cause, resolution, confidence } =
        JSON.parse(message.value!.toString()) as IncidentAnalyzedEvent;


      const [updatedIncident] = await db("incidents")
        .where({ id: incidentId })
        .update({
          ai_summary: { summary, root_cause, resolution, confidence },
          updated_at: new Date(),
        })
        .returning("*");

      if (!updatedIncident) return;
      console.log(` Incident ${incidentId} updated with AI summary`);

        //  Emit Audit Event
      await producer.send({
        topic: "audit.event",
        messages: [
          {
            value: JSON.stringify({
              entity_type: "incident",
              entity_id: incidentId,
              traceId,
              action: "ai_summary_updated",
              details: {
                summary: summary,
                root_cause: root_cause,
                resolution: resolution,
                confidence: confidence,
              },
              user_id: null, // system update
            }),
          },
        ],
      });

      // Optional: trigger alert based on severity confusion
      if (confidence > 0.7 && ["high", "critical"].includes(updatedIncident.severity)) {
      await producer.send({
        topic: "alert.created",
        messages: [
          {
            value: JSON.stringify({
              incident_id: incidentId,
              traceId,
              triggered_by: null,
              message: "AI detected high severity incident.",
              severity: "high"
            }),
          },
        ],
      });
    }
    },
  });
};

export const consumeIncidentCreatedEvent = async () => {
  await consumer1.subscribe({ topic: "incident.created", fromBeginning: false });

  await consumer1.run({
    eachMessage: async ({ topic, partition, message }) => {
      if (!message.value) {
        return;
      }
      const event: IncidentCreatedEvent = JSON.parse(message.value!.toString());
      console.log("Received incident created event:", event.tempId);
      const { tempId, traceId, source, severity, sanitizedSnippet } = event;
      const incidentId = uuidv4();
      const inserted = await db.transaction(async (trx) => {
        const rows = await trx("incidents").insert({
          id: incidentId,
          temp_id: tempId,
          trace_id: traceId,
          source,
          severity,
          sanitized_snippet: sanitizedSnippet,
        }).onConflict("temp_id").ignore().returning("id");
        if (!rows.length) return false;
        await trx("audit_logs").insert({
          action: "incident_created", entity_type: "incident", entity_id: incidentId, user_id: null,
        });
        return true;
      });
      if (!inserted) return;

      // Backfill incident_id on system_events & alerts created during sanitization
      await db("system_events")
        .whereRaw("payload->>'traceId' = ?", [traceId])
        .update({ processed: true });

      const storedEvent: IncidentStoredEvent = {
        incidentId,
        tempId,
        traceId,
        source,
        severity,
        sanitizedSnippet,
        storedAt: new Date().toISOString(),
      };

      await producer.send({
        topic: "incident.stored",
        messages: [{ key: incidentId, value: JSON.stringify(storedEvent) }],
      });

      console.log(
        `Incident stored with ID: ${incidentId} from tempId: ${tempId}`
      );
    },
  });
};
