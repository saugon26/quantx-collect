export function feedbackSmsBody(input: {
  customerName: string;
  shopName: string;
  service: string;
  link: string;
}): string {
  return `Hi ${input.customerName}, thanks for choosing ${input.shopName}. How did everything go with your ${input.service}? Tap for quick private feedback: ${input.link}`;
}

export function feedbackLink(appBaseUrl: string, token: string): string {
  return `${appBaseUrl.replace(/\/$/, "")}/f/${token}`;
}
