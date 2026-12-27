"use client";

import Link from "next/link";
import { type FormEvent, useRef, useState } from "react";
import { showSiteToast } from "@/components/site-toast";

const subjects = [
  "General inquiry",
  "Technical support",
  "Sales inquiry",
  "Billing and pricing",
  "Partnerships",
  "Feedback",
  "Other",
] as const;

type Values = {
  first_name: string;
  last_name: string;
  email: string;
  company: string;
  subject: string;
  message: string;
};
type Field = keyof Values;
const blank: Values = {
  first_name: "", last_name: "", email: "", company: "", subject: "", message: "",
};
const categoryMap: Record<string, string> = {
  general: "General inquiry", technical: "Technical support", sales: "Sales inquiry",
  billing: "Billing and pricing", partnerships: "Partnerships", feature: "Feedback",
};

export function ContactForm({ initialCategory }: { initialCategory?: string }) {
  const [values, setValues] = useState<Values>({
    ...blank, subject: categoryMap[initialCategory ?? ""] ?? "",
  });
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const [reference, setReference] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [website, setWebsite] = useState("");

  function update(field: Field, value: string) {
    setValues((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
  }

  function validate(input: Values): Partial<Record<Field, string>> {
    const result: Partial<Record<Field, string>> = {};
    for (const field of ["first_name", "last_name", "email", "subject", "message"] as const) {
      if (!input[field]) result[field] = "This field is required.";
    }
    if (input.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email)) {
      result.email = "Enter a valid email address.";
    }
    if (input.message.length > 2000) result.message = "Use 2,000 characters or fewer.";
    return result;
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submittingRef.current) return;
    const clean = Object.fromEntries(
      Object.entries(values).map(([key, value]) => [key, value.trim()]),
    ) as Values;
    const nextErrors = validate(clean);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;
    submittingRef.current = true;
    setSubmitting(true);
    setFeedback(null);
    try {
      const response = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...clean, website }),
      });
      if (!response.ok) throw new Error("Contact submission failed");
      const result: { data?: { reference?: string } } = await response.json();
      if (!result.data?.reference) throw new Error("Missing inquiry reference");
      setReference(result.data.reference);
      setValues(blank);
      setWebsite("");
      setFeedback("Your message has been sent successfully.");
      showSiteToast("Your message has been sent successfully.", "success");
    } catch {
      setFeedback("Unable to send your message. Please try again.");
      showSiteToast("Unable to send your message. Please try again.", "error");
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  const field = (name: Field, label: string, placeholder: string, type = "text") => (
    <div className="contact-field" key={name}>
      <label htmlFor={name}>{label}</label>
      <input
        aria-describedby={errors[name] ? `${name}-error` : undefined}
        aria-invalid={Boolean(errors[name])}
        autoComplete={name === "first_name" ? "given-name" : name === "last_name" ? "family-name" : name === "email" ? "email" : name === "company" ? "organization" : undefined}
        id={name}
        maxLength={name === "email" ? 254 : name === "company" ? 160 : 100}
        name={name}
        onChange={(event) => update(name, event.target.value)}
        placeholder={placeholder}
        required={name !== "company"}
        type={type}
        value={values[name]}
      />
      {errors[name] && <span className="contact-error" id={`${name}-error`}>{errors[name]}</span>}
    </div>
  );

  return (
    <div>
      {reference && (
        <div className="contact-success" role="status">
          <strong>Your message has been sent successfully.</strong>
          <span>Inquiry reference: {reference}</span>
          <button onClick={() => { setReference(null); setFeedback(null); }} type="button">Send another message</button>
        </div>
      )}
      <form className="contact-simple-form" noValidate onSubmit={submit}>
        <div className="contact-name-row">
          {field("first_name", "First name", "First name")}
          {field("last_name", "Last name", "Last name")}
        </div>
        {field("email", "Email address", "you@example.com", "email")}
        {field("company", "Company or organization", "Company name")}
        <div className="contact-field">
          <label htmlFor="subject">Subject</label>
          <select aria-describedby={errors.subject ? "subject-error" : undefined} aria-invalid={Boolean(errors.subject)} id="subject" name="subject" onChange={(event) => update("subject", event.target.value)} required value={values.subject}>
            <option disabled value="">Select a subject</option>
            {subjects.map((subject) => <option key={subject} value={subject}>{subject}</option>)}
          </select>
          {errors.subject && <span className="contact-error" id="subject-error">{errors.subject}</span>}
        </div>
        <div className="contact-field">
          <label htmlFor="message">Message</label>
          <textarea aria-describedby={errors.message ? "message-error message-count" : "message-count"} aria-invalid={Boolean(errors.message)} id="message" maxLength={2000} name="message" onChange={(event) => update("message", event.target.value)} placeholder="How can we help you?" required rows={7} value={values.message} />
          <span className="contact-count" id="message-count">{values.message.length} / 2,000 characters</span>
          {errors.message && <span className="contact-error" id="message-error">{errors.message}</span>}
        </div>
        <div aria-hidden="true" className="contact-honeypot">
          <label htmlFor="website">Website</label>
          <input autoComplete="off" id="website" name="website" onChange={(event) => setWebsite(event.target.value)} tabIndex={-1} value={website} />
        </div>
        <p className="contact-privacy">By submitting this form, you acknowledge our <Link href="/privacy">Privacy Policy</Link>.</p>
        <button className="contact-submit" disabled={submitting} type="submit">
          {submitting && <span aria-hidden="true" className="contact-spinner" />}
          {submitting ? "Sending message…" : "Send message"}
        </button>
        {feedback && <p aria-live="polite" className={reference ? "contact-feedback success" : "contact-feedback error"} role={reference ? "status" : "alert"}>{feedback}</p>}
      </form>
    </div>
  );
}
