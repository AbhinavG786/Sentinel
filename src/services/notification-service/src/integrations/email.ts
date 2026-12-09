import { Resend } from "resend";

const apiKey = process.env.RESEND_API_KEY?.trim();
const from = process.env.EMAIL_FROM?.trim();
const to = process.env.EMAIL_TO?.trim();
const resend = apiKey && from && to ? new Resend(apiKey) : undefined;

export async function sendEmail({ body, subject }: { body: string; subject: string }) {
  if (!resend || !from || !to) return;
  try {
    const { error } = await resend.emails.send({ from, to, subject, text: body });
    if (error) console.error("Email provider rejected the notification:", error.name);
  } catch {
    console.error("Email provider could not be reached");
  }
}
