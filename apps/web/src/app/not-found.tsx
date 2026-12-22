import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

export const metadata: Metadata = { title: "Not here" };

export default function NotFound(): ReactNode {
  return (
    <div className="page">
      <div className="empty">
        <h1 className="empty-title">This page had a short run.</h1>
        <p className="empty-text">There is nothing at this address now, or there never was.</p>
        <Link
          href="/markets"
          className="btn btn-light"
        >
          Go to the wall
        </Link>
      </div>
    </div>
  );
}
