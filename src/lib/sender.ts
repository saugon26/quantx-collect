import { randomBytes } from "node:crypto";

export type SmsMessage = {
  to: string;
  body: string;
};

export type SmsSendResult = {
  messageSid: string;
};

export interface SmsSender {
  send(message: SmsMessage): Promise<SmsSendResult>;
}

export type SmsSenderEnv = {
  SMS_LIVE_SENDING?: string;
  TWILIO_ACCOUNT_SID?: string;
  TWILIO_AUTH_TOKEN?: string;
  TWILIO_MESSAGING_SERVICE_SID?: string;
};

export class LogSmsSender implements SmsSender {
  async send(message: SmsMessage): Promise<SmsSendResult> {
    const messageSid = `dryrun_${randomBytes(8).toString("hex")}`;
    console.info(
      JSON.stringify({
        event: "sms_dry_run",
        to: message.to,
        body: message.body,
        messageSid,
      }),
    );
    return { messageSid };
  }
}

export class TwilioMessagingServiceSender implements SmsSender {
  constructor(
    private readonly config: {
      accountSid: string;
      authToken: string;
      messagingServiceSid: string;
      fetchImpl?: typeof fetch;
    },
  ) {}

  async send(message: SmsMessage): Promise<SmsSendResult> {
    const url = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(this.config.accountSid)}/Messages.json`;
    const body = new URLSearchParams({
      To: message.to,
      Body: message.body,
      MessagingServiceSid: this.config.messagingServiceSid,
    });
    const auth = Buffer.from(`${this.config.accountSid}:${this.config.authToken}`).toString(
      "base64",
    );
    const fetchImpl = this.config.fetchImpl ?? fetch;
    const response = await fetchImpl(url, {
      method: "POST",
      headers: {
        Authorization: `Basic ${auth}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body,
    });
    if (!response.ok) {
      const detail = (await response.text()).slice(0, 500);
      throw new Error(`Twilio send failed (${response.status}): ${detail}`);
    }
    const json = (await response.json()) as { sid?: string };
    if (!json.sid) throw new Error("Twilio response did not include a message sid");
    return { messageSid: json.sid };
  }
}

/**
 * Live sending stays off unless SMS_LIVE_SENDING is exactly "true".
 * Anything else, including unset, "false", or "TRUE", uses the log sender.
 */
export function createSmsSender(env: SmsSenderEnv, fetchImpl?: typeof fetch): SmsSender {
  const live = (env.SMS_LIVE_SENDING ?? "").trim() === "true";
  if (!live) return new LogSmsSender();
  if (!env.TWILIO_ACCOUNT_SID || !env.TWILIO_AUTH_TOKEN || !env.TWILIO_MESSAGING_SERVICE_SID) {
    throw new Error(
      "SMS_LIVE_SENDING=true requires TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_MESSAGING_SERVICE_SID",
    );
  }
  return new TwilioMessagingServiceSender({
    accountSid: env.TWILIO_ACCOUNT_SID,
    authToken: env.TWILIO_AUTH_TOKEN,
    messagingServiceSid: env.TWILIO_MESSAGING_SERVICE_SID,
    fetchImpl,
  });
}
