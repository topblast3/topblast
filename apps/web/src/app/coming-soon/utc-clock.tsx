"use client";

import { useEffect, useState } from "react";

const formatter = new Intl.DateTimeFormat("en-GB", {
  timeStyle: "medium",
  hourCycle: "h23",
  timeZone: "UTC",
});

export function UtcClock() {
  const [now, setNow] = useState<Date | null>(null);

  useEffect(() => {
    const update = () => setNow(new Date());
    update();
    const timer = window.setInterval(update, 1_000);
    return () => window.clearInterval(timer);
  }, []);

  return now ? (
    <time dateTime={now.toISOString()}>{formatter.format(now)} UTC</time>
  ) : (
    <span>--:--:-- UTC</span>
  );
}
