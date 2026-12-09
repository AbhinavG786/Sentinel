import { randomUUID } from "node:crypto";
import type { TopicMessages } from "kafkajs";
import { db, sanitizeLogs, type IncidentCreatedEvent } from "@shared/utils";
import { producer } from "./kafka";

export async function prepareIncidentEvent(
  log: { traceId?: string; source: string; severity: IncidentCreatedEvent["severity"]; payloadRef?: string },
  tempId: string,
  database = db,
) {
  const traceId = log.traceId || randomUUID();
  const { sanitizedData, triggeredPolicies } = await sanitizeLogs(database, log, undefined, traceId);
  const timestamp = new Date().toISOString();
  const event: IncidentCreatedEvent = {
    tempId,
    traceId,
    source: log.source,
    severity: log.severity,
    sanitizedSnippet: sanitizedData,
    sanitizedPayloadRef: log.payloadRef,
    timestamp,
  };
  const topicMessages: TopicMessages[] = [
    { topic: "incident.created", messages: [{ key: tempId, value: JSON.stringify(event) }] },
  ];
  if (triggeredPolicies.length) {
    topicMessages.push({
      topic: "policy.violation",
      messages: [{ key: tempId, value: JSON.stringify({ tempId, traceId, violations: triggeredPolicies, timestamp }) }],
    });
  }
  return topicMessages;
}

export async function publishIncidentEvent(topicMessages: TopicMessages[], tempId: string) {
  await producer.sendBatch({ topicMessages });
  console.log(`Incident queued [tempId: ${tempId}]`);
}

export async function produceCreateIncidentEvent(log: Parameters<typeof prepareIncidentEvent>[0]) {
  const tempId = randomUUID();
  await publishIncidentEvent(await prepareIncidentEvent(log, tempId), tempId);
}
