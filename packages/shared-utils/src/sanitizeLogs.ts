import { Knex } from "knex";

//  Basic static regexes
const staticPatterns = [
  {
    regex: /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi,
    replace: "[REDACTED_EMAIL]",
  },
  { regex: /\b(?:\d{1,3}\.){3}\d{1,3}\b/g, replace: "[REDACTED_IP]" },
  {
    regex: /(?<=['"]?key['"]?\s*[:=]\s*['"]?)[a-zA-Z0-9-_]{16,}(?=['"]?)/gi,
    replace: "[REDACTED_API_KEY]",
  },
  {
    regex: /(?<=token['"]?\s*[:=]\s*['"]?)[A-Za-z0-9._~+/-]+=*/gi,
    replace: "[REDACTED_TOKEN]",
  },
];

// Consume quoted values in full, including spaces and escaped quotes.
const inlinePassword = /(?<=password['"]?\s*[:=]\s*)(?:"(?:\\[\s\S]|[^"\\])*(?:"|\\?$)|'(?:\\[\s\S]|[^'\\])*(?:'|\\?$)|[^'"\s]+)/gi;

const sensitiveFields: Record<string, string> = {
  authorization: "[REDACTED_TOKEN]",
  token: "[REDACTED_TOKEN]",
  accesstoken: "[REDACTED_TOKEN]",
  refreshtoken: "[REDACTED_TOKEN]",
  password: "[REDACTED_PASSWORD]",
  passwordhash: "[REDACTED_PASSWORD]",
  apikey: "[REDACTED_API_KEY]",
  xapikey: "[REDACTED_API_KEY]",
};

export async function sanitizeLogs(
  db: Knex,
  logs: any,
  userId?: string,
  traceId?: string
) {
  let dataString = JSON.stringify(logs, (key, value) => {
    const field = key.replace(/[_-]/g, "").toLowerCase();
    if (Object.prototype.hasOwnProperty.call(sensitiveFields, field)) return sensitiveFields[field];
    if (typeof value !== "string") return value;

    let text = value.replace(inlinePassword, (password: string) => {
      const quote = password[0];
      return quote === "'" || quote === '"'
        ? quote + "[REDACTED_PASSWORD]" + quote
        : "[REDACTED_PASSWORD]";
    });
    text = text.replace(/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, "Bearer [REDACTED_TOKEN]");
    for (const { regex, replace } of staticPatterns) {
      text = text.replace(regex, replace);
    }
    return text;
  });
  const triggeredPolicies: any[] = [];

  // STEP 2 — Load active knowledge policies
  const policies = await db("knowledge_policies").select("*");

  for (const policy of policies) {
    let matched = false;

    // Check blocked keywords
    if (policy.blocked_keywords?.length) {
      for (const keyword of policy.blocked_keywords) {
        if (!keyword) continue;
        const regex = new RegExp(keyword.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
        if (regex.test(dataString)) {
          matched = true;
          triggeredPolicies.push({
            policy,
            keyword,
            action: "blocked",
          });
          dataString = dataString.replace(regex, "[REDACTED_POLICY]");
        }
      }
    }

    // Check allowed domains (optional, e.g., whitelist enforcement)
    if (policy.allowed_domains?.length) {
      for (const domain of policy.allowed_domains) {
        const domainRegex = new RegExp(domain.replace(/\./g, "\\."), "gi");
        if (!domainRegex.test(dataString)) {
          matched = true;
          triggeredPolicies.push({
            policy,
            keyword: domain,
            action: "warned",
          });
        }
      }
    }

    if (matched) {
      // Record event in system_events (traceId enables backfill of incident_id later)
      await db("system_events").insert({
        event_type: "POLICY_TRIGGERED",
        source: "firewall_sanitization",
        payload: JSON.stringify({
          policy_id: policy.id,
          user_id: userId || null,
          traceId: traceId || null,
          triggered_keywords: triggeredPolicies.map(p => p.keyword),
        }),
      });
    }
  }

  return {
    sanitizedData:dataString,
    triggeredPolicies
  };
}
