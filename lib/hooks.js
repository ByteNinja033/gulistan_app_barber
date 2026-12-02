"use client";
import { useEffect, useState } from "react";
/** Re-renders every second (for the 15-minute hold countdown). */
export const useNow = () => {
  const [n, setN] = useState(() => new Date());
  useEffect(() => { const i = setInterval(() => setN(new Date()), 1000); return () => clearInterval(i); }, []);
  return n;
};
