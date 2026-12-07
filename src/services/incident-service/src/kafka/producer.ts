import { producer } from "./kafka";
import { Incident } from "../helpers/incidents.helpers";
import type { IncidentStoredEvent } from "@shared/utils";

export const sendIncidentEvent = async (incident: Incident) => {
  try {
    const stored: IncidentStoredEvent = {
      incidentId: incident.id!,
      tempId: incident.temp_id,
      traceId: incident.trace_id,
      source: incident.source,
      severity: incident.severity,
      sanitizedSnippet: incident.sanitized_snippet,
      storedAt: new Date().toISOString(),
    };
    await producer.sendBatch({
      topicMessages: [
        {
          topic: "incident.manual_created",
          messages: [{ key: stored.incidentId, value: JSON.stringify(incident) }],
        },
        {
          topic: "incident.stored",
          messages: [{ key: stored.incidentId, value: JSON.stringify(stored) }],
        },
      ],
    });
  } catch (error) {
    console.error("Error sending incident event:", error);
  }
};
