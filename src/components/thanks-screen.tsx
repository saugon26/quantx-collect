import type { ThankYouModel } from "../lib/feedback";

/**
 * Shown after every rating and after a counter QR submission.
 * Do not branch on the score. Google treats a rating-based review
 * ask as review gating and can suspend the shop's profile.
 */
export function ThanksScreen({ model }: { model: ThankYouModel }) {
  return (
    <main className="wrap">
      <article className="card">
        <p className="eyebrow">{model.shopName}</p>
        <h1>Thank you</h1>
        <p className="lede">Your feedback goes straight to the shop. We read every note.</p>
        {model.googleReviewUrl ? (
          <>
            <a
              className="button"
              data-testid="google-review-link"
              href={model.googleReviewUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              Leave a Google review
            </a>
            <p className="review-url">{model.googleReviewUrl}</p>
          </>
        ) : null}
        <p className="fine">You can close this page.</p>
      </article>
    </main>
  );
}
