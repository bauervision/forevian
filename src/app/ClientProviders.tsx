"use client";
import React from "react";
import { AuthProvider } from "./providers/AuthProvider";
import { HouseholdProvider } from "./providers/HouseholdProvider";
import { CategoriesProvider } from "./providers/CategoriesProvider";
import { AliasesProvider } from "./providers/AliasesProvider";
import { ReconcilerProvider } from "./providers/ReconcilerProvider";
import { BrandMapProvider } from "./providers/BrandMapProvider";
import LocalMigrationBanner from "@/components/LocalMigrationBanner";

export default function ClientProviders({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <AuthProvider>
      <HouseholdProvider>
        <CategoriesProvider>
          <AliasesProvider>
            <ReconcilerProvider>
              <BrandMapProvider>
                <LocalMigrationBanner />
                {children}
              </BrandMapProvider>
            </ReconcilerProvider>
          </AliasesProvider>
        </CategoriesProvider>
      </HouseholdProvider>
    </AuthProvider>
  );
}
