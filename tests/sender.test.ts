import { describe, expect, test } from "vitest";
import { createSmsSender, LogSmsSender, TwilioMessagingServiceSender } from "../src/lib/sender";
import { feedbackSmsBody } from "../src/lib/sms";

describe("sms sender", () => {
  test("builds the feedback text exactly", () => {
    expect(
      feedbackSmsBody({
        customerName: "Jane",
        shopName: "Riverside Auto",
        service: "brake job",
        link: "https://example.com/f/abc",
      }),
    ).toBe(
      "Hi Jane, thanks for choosing Riverside Auto. How did everything go with your brake job? Tap for quick private feedback: https://example.com/f/abc",
    );
  });

  test("live sending is off unless SMS_LIVE_SENDING is exactly true", () => {
    expect(createSmsSender({})).toBeInstanceOf(LogSmsSender);
    expect(createSmsSender({ SMS_LIVE_SENDING: "false" })).toBeInstanceOf(LogSmsSender);
    expect(createSmsSender({ SMS_LIVE_SENDING: "TRUE" })).toBeInstanceOf(LogSmsSender);
    expect(createSmsSender({ SMS_LIVE_SENDING: "" })).toBeInstanceOf(LogSmsSender);
    expect(() => createSmsSender({ SMS_LIVE_SENDING: "true" })).toThrow(/TWILIO_ACCOUNT_SID/);
    const live = createSmsSender({
      SMS_LIVE_SENDING: "true",
      TWILIO_ACCOUNT_SID: "ACxxx",
      TWILIO_AUTH_TOKEN: "token",
      TWILIO_MESSAGING_SERVICE_SID: "MGxxx",
    });
    expect(live).toBeInstanceOf(TwilioMessagingServiceSender);
  });

  test("the Twilio sender posts to the messaging service and does not set a from number", async () => {
    const calls: Array<{ url: string; body: string; auth: string }> = [];
    const fetchImpl: typeof fetch = async (url, init) => {
      const headers = init?.headers as Record<string, string>;
      calls.push({
        url: String(url),
        body: String(init?.body),
        auth: headers.Authorization ?? "",
      });
      return new Response(JSON.stringify({ sid: "SMabc" }), { status: 200 });
    };
    const sender = new TwilioMessagingServiceSender({
      accountSid: "ACxxx",
      authToken: "token",
      messagingServiceSid: "MGxxx",
      fetchImpl,
    });
    const result = await sender.send({ to: "+15555550123", body: "Hello" });
    expect(result.messageSid).toBe("SMabc");
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe("https://api.twilio.com/2010-04-01/Accounts/ACxxx/Messages.json");
    expect(calls[0]?.body).toContain("MessagingServiceSid=MGxxx");
    expect(calls[0]?.body).toContain("To=%2B15555550123");
    expect(calls[0]?.body).not.toContain("From=");
    expect(calls[0]?.auth.startsWith("Basic ")).toBe(true);
  });
});
