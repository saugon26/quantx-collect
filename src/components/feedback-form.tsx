import { THEME_LABELS, THEME_TAGS } from "../lib/themes";

export function FeedbackForm(props: {
  shopName: string;
  serviceDescription?: string | null;
  token?: string;
  shopSlug?: string;
  error?: string;
}) {
  const question = props.serviceDescription
    ? `How did everything go with your ${props.serviceDescription}?`
    : "How did everything go?";

  return (
    <article className="card">
      <p className="eyebrow">{props.shopName}</p>
      <h1>Quick feedback</h1>
      <p className="lede">Private note to the shop. It takes about half a minute.</p>
      {props.error ? <p className="banner warn">{props.error}</p> : null}
      <form method="post" action="/api/feedback">
        {props.token ? <input type="hidden" name="token" value={props.token} /> : null}
        {props.shopSlug ? <input type="hidden" name="shopSlug" value={props.shopSlug} /> : null}
        <fieldset>
          <legend>{question}</legend>
          <div className="ratings">
            {[1, 2, 3, 4, 5].map((score) => (
              <label className="rating" key={score}>
                <input type="radio" name="rating" value={score} required />
                <span>{score}</span>
              </label>
            ))}
          </div>
          <div className="scale">
            <span>Poor</span>
            <span>Great</span>
          </div>
        </fieldset>
        <p className="field-label">What stood out? Optional.</p>
        <div className="themes">
          {THEME_TAGS.map((theme) => (
            <label className="theme" key={theme}>
              <input type="checkbox" name="themes" value={theme} />
              <span>{THEME_LABELS[theme]}</span>
            </label>
          ))}
        </div>
        <label className="field" htmlFor="comment">
          Anything we should know? Optional.
        </label>
        <textarea id="comment" name="comment" maxLength={2000} />
        <button type="submit">Send feedback</button>
      </form>
    </article>
  );
}
