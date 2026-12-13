import {kafka} from "@shared/utils";
import { Consumer } from "kafkajs";
import { Producer } from "kafkajs";
import { getLiteLLMTimeoutMs } from "../ai/analyzer";

export const producer: Producer = kafka.producer();

export const consumer: Consumer = kafka.consumer({
  groupId: "firewall-analyzer",
  // KafkaJS sends heartbeats between messages, so allow time for CPU inference.
  sessionTimeout: process.env.AI_PROVIDER?.trim().toLowerCase() === "litellm"
    ? getLiteLLMTimeoutMs() + 30_000
    : 30_000,
});

export const initKafka= async () => {
  await producer.connect();
  console.log("Kafka Producer connected");
  await consumer.connect();
  console.log("Kafka Consumer connected");
}
