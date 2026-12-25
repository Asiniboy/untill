"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Ascii from "./Ascii";
import { story } from "@/config/story";
export default function Heart({
  secret,
  reduced,
  onUnlock,
  onReady,
}: {
  secret: boolean;
  reduced: boolean;
  onUnlock: () => void;
  onReady: () => void;
}) {
  const [holding, setHolding] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const ring = useRef<SVGCircleElement>(null);
  const power = useRef(0),
    frame = useRef(0),
    reset = useRef(0),
    active = useRef(false),
    complete = useRef(secret);
  const getIntensity = useCallback(() => power.current, []);
  const paint = useCallback((p: number) => {
    power.current = p;
    if (ring.current)
      ring.current.style.strokeDashoffset = String(628 * (1 - p));
    root.current?.style.setProperty("--heart-intensity", String(p));
  }, []);
  useEffect(() => {
    complete.current = secret;
    if (secret) {
      cancelAnimationFrame(frame.current);
      cancelAnimationFrame(reset.current);
      paint(1);
    }
  }, [secret, paint]);
  const end = useCallback(() => {
    active.current = false;
    setHolding(false);
    cancelAnimationFrame(frame.current);
    cancelAnimationFrame(reset.current);
    if (complete.current) return;
    const from = power.current,
      start = performance.now();
    function fade(t: number) {
      paint(from * (1 - Math.min(1, (t - start) / 300)));
      if (t - start < 300) reset.current = requestAnimationFrame(fade);
    }
    reset.current = requestAnimationFrame(fade);
  }, [paint]);
  useEffect(() => {
    const pause = () => {
      if (document.hidden) end();
    };
    document.addEventListener("visibilitychange", pause);
    return () => {
      document.removeEventListener("visibilitychange", pause);
      cancelAnimationFrame(frame.current);
      cancelAnimationFrame(reset.current);
    };
  }, [end]);
  function begin() {
    if (complete.current || active.current) return;
    active.current = true;
    setHolding(true);
    cancelAnimationFrame(reset.current);
    const start = performance.now();
    function tick(t: number) {
      if (!active.current) return;
      const p = Math.max(
        0,
        Math.min(1, (t - start) / (story.duration.hold * 1000)),
      );
      paint(p);
      if (p === 1) {
        complete.current = true;
        setHolding(false);
        active.current = false;
        onUnlock();
      } else frame.current = requestAnimationFrame(tick);
    }
    frame.current = requestAnimationFrame(tick);
  }
  return (
    <div ref={root} className={`heart-interaction ${secret ? "unlocked" : ""}`}>
      <div className="heart-canvas">
        <Ascii
          mode="heart"
          reduced={reduced}
          getIntensity={getIntensity}
          onReady={onReady}
        />
      </div>
      <button
        className="hold-heart"
        onContextMenu={(e) => e.preventDefault()}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          begin();
        }}
        onPointerUp={end}
        onPointerCancel={end}
        onLostPointerCapture={end}
        onKeyDown={(e) => {
          if ((e.key === " " || e.key === "Enter") && !e.repeat) {
            e.preventDefault();
            begin();
          }
        }}
        onKeyUp={(e) => {
          if (e.key === " " || e.key === "Enter") {
            e.preventDefault();
            end();
          }
        }}
        aria-label={story.holdInstruction}
      >
        <svg
          className={`heart-progress ${holding ? "is-holding" : ""}`}
          viewBox="0 0 220 220"
          aria-hidden="true"
        >
          <circle
            ref={ring}
            cx="110"
            cy="110"
            r="100"
            style={{ strokeDasharray: 628, strokeDashoffset: 628 }}
          />
        </svg>
      </button>
      {!secret && (
        <p
          className={`heart-instruction ${holding ? "is-holding" : ""}`}
          aria-live="polite"
        >
          {holding ? story.holdActive : story.holdVisible}
        </p>
      )}
    </div>
  );
}
