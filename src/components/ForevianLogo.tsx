"use client";

import React from "react";

export default function ForevianLogo({
  size = 28,
  className = "h-7 w-7",
}: {
  size?: number;
  className?: string;
}) {
  const uid = React.useId();
  const bgId = `forevian-bg-${uid}`;
  const glowId = `forevian-glow-${uid}`;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 192 192"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient id={bgId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#0f172a" />
          <stop offset="100%" stopColor="#0a0a0a" />
        </linearGradient>
        <linearGradient id={glowId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#22d3ee" stopOpacity="0.28" />
          <stop offset="100%" stopColor="#06b6d4" stopOpacity="0.04" />
        </linearGradient>
      </defs>
      <rect width="192" height="192" rx="42" fill={`url(#${bgId})`} />
      <rect
        x="8"
        y="8"
        width="176"
        height="176"
        rx="36"
        fill={`url(#${glowId})`}
        stroke="#22d3ee"
        strokeOpacity="0.35"
        strokeWidth="3"
      />
      <path
        d="M 43 146 L 149 146"
        stroke="#334155"
        strokeWidth="8"
        strokeLinecap="round"
      />
      <path
        d="M 43 128 L 79 96 L 108 113 L 149 61"
        fill="none"
        stroke="#22d3ee"
        strokeWidth="12"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="149" cy="61" r="9" fill="#67e8f9" />
    </svg>
  );
}
