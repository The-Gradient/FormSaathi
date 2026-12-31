import type { Metadata } from "next";
import { FormAgent } from "@/views/FormAgent";

export const metadata: Metadata = {
  title: "Form Agent: prepare your files from the exam notification",
  description:
    "Upload an exam notification PDF. The agent finds the photo, signature and document rules, prepares your files to match, and checks the result.",
};

const STEPS = [
  "Upload the official notification PDF. The agent finds each file you must upload and its rules.",
  "Check the rules against the quotes from the notification, and change any that are wrong.",
  "Add your photo, signature and documents. Turn any that are sideways.",
  "The agent straightens, trims, resizes, converts and compresses them, then checks each one.",
  "View each file, compare it with the original, and download.",
];

export default function Page() {
  return (
    <div className="mx-auto max-w-3xl pt-6">
      <h1 className="text-3xl font-bold tracking-tight">Form Agent</h1>
      <p className="mt-2 text-lg text-muted">
        Give it the exam notification and your files. It reads the upload rules, prepares each file to match, and checks the result.
      </p>
      <div className="mt-6"><FormAgent /></div>
      <section className="mt-12">
        <h2 className="text-xl font-bold">How it works</h2>
        <ol className="mt-3 list-decimal space-y-2 pl-6 marker:font-semibold">
          {STEPS.map((step) => <li key={step}>{step}</li>)}
        </ol>
      </section>
      <section className="mt-10">
        <h2 className="text-xl font-bold">What is sent and what stays</h2>
        <p className="mt-3 text-muted">
          The notification PDF goes to our server and an AI provider. We delete the PDF after reading it and keep the rules we
          found until nobody has used them for 7 days, so others with the same notification get them at once. Your photos, signatures and documents never leave this device. The agent receives only their
          measurements, such as file size, dimensions, page count and tilt.
        </p>
      </section>
    </div>
  );
}
