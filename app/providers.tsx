"use client";

import {
  SessionProvider,
} from "next-auth/react";

import ButtonPressFeedback from "@/components/root/ButtonPressFeedback";

export default function Providers({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <SessionProvider>
      <ButtonPressFeedback />
      {children}
    </SessionProvider>
  );
}
