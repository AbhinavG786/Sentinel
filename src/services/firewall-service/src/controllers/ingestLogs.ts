import { Request,Response } from "express";
import { produceCreateIncidentEvent } from "../kafka/producer";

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
    try {
        await produceCreateIncidentEvent(logs);
        res.status(200).json({message: "Logs ingested successfully"});
    } catch (error) {
        console.error("Error ingesting logs:", error);
        res.status(500).json({message: "Error ingesting logs"});
    }
}
