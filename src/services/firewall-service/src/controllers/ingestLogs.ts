import { Request,Response } from "express";
import { createHmac } from "node:crypto";
import { db, getJwtSecret } from "@shared/utils";
import { prepareIncidentEvent, produceCreateIncidentEvent, publishIncidentEvent } from "../kafka/producer";

export const ingestLogs = async (req:Request, res:Response) => {
    const { logs } = req.body ?? {};
    if (
        typeof logs?.source !== "string" || !logs.source.trim() || logs.source.length > 255 ||
        typeof logs.message !== "string" || !logs.message.trim() ||
        !["low", "medium", "high", "critical"].includes(logs.severity)
    ) {
        return res.status(400).json({message: "Invalid logs: source, severity, and message are required"});
    }
    if (logs.traceId !== undefined && (
        typeof logs.traceId !== "string" || !logs.traceId.trim() || logs.traceId.length > 255
    )) {
        return res.status(400).json({ message: "traceId must be a string of 1 to 255 characters" });
    }
    const key = req.get("Idempotency-Key");
    if (key !== undefined && !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(key)) {
        return res.status(400).json({ message: "Idempotency-Key must be a UUID" });
    }
    try {
        if (!key) {
            await produceCreateIncidentEvent(logs);
            return res.status(200).json({ message: "Logs ingested successfully" });
        }

        const receiptKey = { project_id: res.locals.projectId, delivery_id: key.toLowerCase() };
        // A keyed digest keeps raw log data out of the receipt.
        const digest = createHmac("sha256", getJwtSecret()).update(JSON.stringify(logs)).digest("hex");
        await db("ingest_receipts").insert({ ...receiptKey, payload_digest: digest })
            .onConflict(["project_id", "delivery_id"]).ignore();

        const outcome = await db.transaction(async (trx) => {
            const receipt = await trx("ingest_receipts").where(receiptKey).forUpdate().first();
            if (receipt.payload_digest !== digest) return "conflict";
            if (receipt.accepted_at) return "accepted";

            if (!receipt.topic_messages) {
                const messages = await prepareIncidentEvent(logs, receipt.temp_id, trx);
                await trx("ingest_receipts").where(receiptKey).update({ topic_messages: JSON.stringify(messages) });
            }
            return "staged";
        });
        if (outcome === "conflict") {
            return res.status(409).json({ message: "Idempotency-Key already used for another payload" });
        }
        if (outcome === "staged") {
            // Commit sanitization and stage the event before publishing. Retries reuse that event.
            await db.transaction(async (trx) => {
                const receipt = await trx("ingest_receipts").where(receiptKey).forUpdate().first();
                if (receipt.accepted_at) return;
                await publishIncidentEvent(receipt.topic_messages, receipt.temp_id);
                await trx("ingest_receipts").where(receiptKey)
                    .update({ accepted_at: trx.fn.now(), topic_messages: null });
            });
        }
        res.status(200).json({message: "Logs ingested successfully"});
    } catch (error) {
        console.error("Error ingesting logs:", error);
        res.status(500).json({message: "Error ingesting logs"});
    }
}
