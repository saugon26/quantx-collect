export type AppEnv = {
  DATABASE_URL?: string;
  PGLITE_DATA_DIR?: string;
  APP_BASE_URL: string;
  SMS_LIVE_SENDING?: string;
  TWILIO_ACCOUNT_SID?: string;
  TWILIO_AUTH_TOKEN?: string;
  TWILIO_MESSAGING_SERVICE_SID?: string;
  CRON_SECRET?: string;
  PICKUP_WEBHOOK_SECRET?: string;
  OWNER_ACCESS_TOKEN?: string;
};

function blankToUndefined(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

export function readEnv(source: NodeJS.ProcessEnv = process.env): AppEnv {
  const base = blankToUndefined(source.APP_BASE_URL) ?? "http://localhost:3000";
  return {
    DATABASE_URL: blankToUndefined(source.DATABASE_URL),
    PGLITE_DATA_DIR: blankToUndefined(source.PGLITE_DATA_DIR),
    APP_BASE_URL: base.replace(/\/$/, ""),
    SMS_LIVE_SENDING: source.SMS_LIVE_SENDING,
    TWILIO_ACCOUNT_SID: blankToUndefined(source.TWILIO_ACCOUNT_SID),
    TWILIO_AUTH_TOKEN: blankToUndefined(source.TWILIO_AUTH_TOKEN),
    TWILIO_MESSAGING_SERVICE_SID: blankToUndefined(source.TWILIO_MESSAGING_SERVICE_SID),
    CRON_SECRET: blankToUndefined(source.CRON_SECRET),
    PICKUP_WEBHOOK_SECRET: blankToUndefined(source.PICKUP_WEBHOOK_SECRET),
    OWNER_ACCESS_TOKEN: blankToUndefined(source.OWNER_ACCESS_TOKEN),
  };
}
