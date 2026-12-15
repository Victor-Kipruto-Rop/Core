"use client";

import { useState, type FormEvent } from "react";
import { CheckCircle2, Send, ThumbsDown, ThumbsUp } from "lucide-react";

const feedbackReasons = [
  ["missing_information", "Missing information"],
  ["incorrect_instructions", "Incorrect instructions"],
  ["unclear_explanations", "Unclear explanations"],
  ["outdated_content", "Outdated content"],
  ["broken_examples", "Broken examples"],
  ["other", "Other"],
] as const;

type FeedbackReason = (typeof feedbackReasons)[number][0];

export function DocsFeedbackForm({
  pageSlug,
  pageVersion,
}: {
  pageSlug: string;
  pageVersion: string;
}) {
  const [vote, setVote] = useState<boolean | null>(null);
  const [reasons, setReasons] = useState<FeedbackReason[]>([]);
  const [details, setDetails] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submitFeedback(
    helpful: boolean,
    selectedReasons: FeedbackReason[] = [],
    feedbackDetails = "",
  ) {
    setVote(helpful);
    setSubmitting(true);
    setError(null);
    try {
      const response = await fetch("/api/docs-feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          page_slug: pageSlug,
          page_version: pageVersion,
          helpful,
          reasons: selectedReasons,
          details: feedbackDetails,
        }),
      });
      if (!response.ok) {
        if (response.status === 429) {
          setError(
            "Too many submissions right now. Please try again in a minute.",
          );
        } else {
          setError(
            "Feedback could not be saved. Please try again later or contact support.",
          );
        }
        return;
      }
      setSubmitted(true);
    } catch (error) {
      if (
        error instanceof TypeError ||
        (error instanceof DOMException &&
          (error.name === "AbortError" || error.name === "TimeoutError"))
      ) {
        setError(
          "Feedback could not be saved. Check your connection and try again.",
        );
      } else {
        throw error;
      }
    } finally {
      setSubmitting(false);
    }
  }

  function toggleReason(reason: FeedbackReason) {
    setReasons((selected) =>
      selected.includes(reason)
        ? selected.filter((item) => item !== reason)
        : [...selected, reason],
    );
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submitFeedback(false, reasons, details);
  }

  if (submitted) {
    return (
      <div
        className="docs-article-feedback docs-feedback-success"
        role="status"
      >
        <CheckCircle2 aria-hidden="true" size={18} />
        <p>
          Thank you! Your feedback for <strong>{pageSlug}</strong> (v
          {pageVersion}) has been logged to help improve Core documentation.
        </p>
      </div>
    );
  }

  return (
    <section
      aria-labelledby="docs-feedback-question"
      className="docs-article-feedback"
    >
      <div className="docs-feedback-question-row">
        <strong id="docs-feedback-question">Was this page helpful?</strong>
        <div className="docs-feedback-vote">
          <button
            aria-pressed={vote === true}
            className={vote === true ? "is-selected" : undefined}
            disabled={submitting}
            onClick={() => void submitFeedback(true)}
            type="button"
          >
            <ThumbsUp aria-hidden="true" size={15} />
            Yes
          </button>
          <button
            aria-expanded={vote === false}
            aria-controls="docs-feedback-details-form"
            aria-pressed={vote === false}
            className={vote === false ? "is-selected" : undefined}
            disabled={submitting}
            onClick={() => {
              setVote(false);
              setError(null);
            }}
            type="button"
          >
            <ThumbsDown aria-hidden="true" size={15} />
            No
          </button>
        </div>
      </div>

      {vote === false && (
        <form
          className="docs-feedback-details"
          id="docs-feedback-details-form"
          onSubmit={handleSubmit}
        >
          <fieldset disabled={submitting}>
            <legend>What could be improved?</legend>
            <div className="docs-feedback-reasons">
              {feedbackReasons.map(([value, label]) => (
                <button
                  aria-pressed={reasons.includes(value)}
                  className={
                    reasons.includes(value) ? "is-selected" : undefined
                  }
                  key={value}
                  onClick={() => toggleReason(value)}
                  type="button"
                >
                  {label}
                </button>
              ))}
            </div>
            <label
              className="docs-feedback-details-label"
              htmlFor="docs-feedback-details"
            >
              <span className="sr-only">Optional feedback details</span>
              <textarea
                id="docs-feedback-details"
                maxLength={2000}
                onChange={(event) => setDetails(event.currentTarget.value)}
                placeholder="Optional details (please do not include API keys or sensitive credentials)..."
                value={details}
              />
            </label>
          </fieldset>
          {error && (
            <p className="docs-feedback-error" role="alert">
              {error}
            </p>
          )}
          {submitting && (
            <p className="docs-feedback-status" role="status">
              Sending feedback…
            </p>
          )}
          <button
            className="docs-feedback-submit"
            disabled={submitting}
            type="submit"
          >
            <Send aria-hidden="true" size={14} />
            {submitting ? "Sending…" : "Submit feedback"}
          </button>
        </form>
      )}

      {submitting && vote === true && (
        <p className="docs-feedback-status" role="status">
          Sending feedback…
        </p>
      )}
      {error && vote === true && (
        <p className="docs-feedback-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
