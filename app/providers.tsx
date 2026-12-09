"use client";

import {
  SessionProvider,
} from "next-auth/react";

import ButtonPressFeedback from "@/components/root/ButtonPressFeedback";
import CommerceProvider from "@/components/root/commerce/CommerceProvider";

export default function Providers({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <SessionProvider>
      <CommerceProvider>
        <ButtonPressFeedback />
        {children}
      </CommerceProvider>
    </SessionProvider>
  );
}
