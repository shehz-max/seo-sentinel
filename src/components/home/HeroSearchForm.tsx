"use client";

import { ArrowRight, Search } from "lucide-react";
import { useState } from "react";
import { useRouter } from "next/navigation";

import { useAuth } from "@/contexts/AuthContext";
import { hasGuestRemaining, incrementGuestUsage } from "@/lib/limits";

export default function HeroSearchForm() {
  const [domain, setDomain] = useState("");
  const router = useRouter();
  const { user } = useAuth();

  const handleAnalyze = (e: React.FormEvent) => {
    e.preventDefault();
    if (!domain) return;

    // If user is logged in, they are unlimited.
    if (user) {
      router.push(`/result/${encodeURIComponent(domain)}`);
      return;
    }

    // If guest, check limits
    if (hasGuestRemaining()) {
      incrementGuestUsage();
      router.push(`/result/${encodeURIComponent(domain)}`);
    } else {
      // Limit reached -> Redirect to Signup with context
      // We encode the return URL so they come back to results after signing up!
      const returnUrl = `/result/${encodeURIComponent(domain)}`;
      router.push(`/login?redirect=${encodeURIComponent(returnUrl)}`);
    }
  };

  return (
    <form onSubmit={handleAnalyze} className="max-w-xl mx-auto mb-12 relative group px-2">
      {/* ... keeping form input styling same ... */}
      <div className="absolute -inset-1 bg-gradient-to-r from-primary to-secondary rounded-xl blur opacity-30 group-hover:opacity-60 transition duration-1000"></div>
      <div className="relative glass-dark rounded-xl p-1.5 shadow-2xl flex flex-col sm:flex-row items-stretch sm:items-center border border-primary/20 gap-2">
        <div className="flex items-center flex-1 px-2">
          <Search className="h-5 w-5 text-primary ml-2 hidden sm:block" />
          <input
            type="text"
            value={domain}
            onChange={(e) => setDomain(e.target.value)}
            placeholder="Paste URLs (e.g. example.com)"
            className="flex-1 p-3 text-base sm:text-lg bg-transparent border-none focus:ring-0 text-white placeholder-gray-500 outline-none w-full"
          />
        </div>
        <button type="submit" className="bg-gradient-to-r from-primary to-primary-dark hover:scale-[1.02] active:scale-95 text-white px-8 py-3.5 sm:py-3 rounded-lg font-bold transition-all shadow-lg shadow-primary/30 flex items-center justify-center whitespace-nowrap">
          Check Spams <ArrowRight className="ml-2 h-4 w-4" />
        </button>
      </div>
    </form>
  );
}
